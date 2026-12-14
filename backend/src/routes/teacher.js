import express from "express";
import { randomUUID } from "crypto";
import { Roles, TraitRatings, PsychomotorSkills } from "../constants.js";
import { authRequired, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../http.js";
import { listAssignmentsByTeacher, getAssignmentByTriplet } from "../repos/assignments.js";
import { listClassesByFormTeacher, getClassById } from "../repos/classes.js";
import { listSubjects, getSubjectById, createSubject, deleteSubject } from "../repos/subjects.js";
import { listStudentsByClass, listStudentsForSessionClass, getStudentById, createStudentWithParent, updateStudent, deleteStudent } from "../repos/students.js";
import { validateStudentUpdatePayload, validateStudentPayload } from "../validation.js";
import { isPublished } from "../repos/publishes.js";
import { upsertNumericScore, upsertTraitScore } from "../repos/scores.js";
import { setTeacherRemark, listRemarksForStudents, setPsychomotor } from "../repos/remarks.js";
import { setReleaseStatus, listReleasesForClass } from "../repos/releases.js";
import { getSchoolSettings } from "../repos/config.js";
import { generateStudentId, generateParentUsername } from "../ids.js";
import { hashPassword } from "../security.js";
import { getUserByUsername, updateUser, deleteUser } from "../repos/users.js";
import { sendResultReleasedEmail } from "../services/email.js";
import { logActivity } from "../services/activityLog.js";
import { isReligiousStudiesAlias, normalizeLevel, RELIGIOUS_STUDIES_NAME } from "../subjectAliases.js";
import { isSubjectAvailableForClass, isStudentEligibleForSubject, getSubjectCategory } from "../subjectEligibility.js";
import { generatedPerformanceRemarks } from "../compute.js";
import { buildClassPerformanceRows, buildResultEntryStatus } from "../services/classPerformance.js";
import { SafeDatabase } from "../firestore-utils/index.js";

export const teacherRouter = express.Router();

teacherRouter.use(authRequired, requireRole(Roles.TEACHER, Roles.ADMIN));

/**
 * Resolves a subjectId to its canonical ID.
 * For Religious Studies variants (IRS, CRS, or renamed "Religious Studies"),
 * all variants resolve to a single canonical subject ID.
 */
async function resolveScoreSubjectId(subjectId) {
  const selectedSubject = await getSubjectById(String(subjectId));
  if (!selectedSubject) return { subjectId: String(subjectId), aliasIds: [] };

  const selectedLevel = normalizeLevel(selectedSubject.level);
  const selectedTrack = selectedLevel === "SSS" ? (selectedSubject.track || "General") : (selectedSubject.track || "");
  const allSubjects = await listSubjects();
  const related = allSubjects.filter((subject) => {
    const subjectLevel = normalizeLevel(subject.level);
    const subjectTrack = subjectLevel === "SSS" ? (subject.track || "General") : (subject.track || "");
    const sameLevelAndTrack = subjectLevel === selectedLevel && subjectTrack === selectedTrack;
    const religiousName = subject.name === RELIGIOUS_STUDIES_NAME || isReligiousStudiesAlias(subject.originalName || subject.name);
    return sameLevelAndTrack && religiousName;
  });

  const canonical = related.find((subject) => subject.name === RELIGIOUS_STUDIES_NAME && !isReligiousStudiesAlias(subject.originalName || subject.name));
  const finalSubjectId = canonical?.id || selectedSubject.id;
  return {
    subjectId: finalSubjectId,
    aliasIds: related.map((subject) => subject.id).filter((id) => id && id !== finalSubjectId)
  };
}

/**
 * Checks whether a teacher is allowed to enter scores for a given subject in a class.
 * Handles the Religious Studies edge case where two teachers (IRS + CRS) share the
 * same canonical subject. If either teacher has an assignment for any religious-studies
 * variant in the class, both are allowed to enter scores.
 */
async function canTeacherEnterSubject({ teacherUsername, classId, subjectId, aliasIds = [], role = null }) {
  if (role === Roles.ADMIN) return true;
  const [cls, subject] = await Promise.all([
    getClassById(classId),
    getSubjectById(subjectId)
  ]);
  if (cls && subject && !isSubjectAvailableForClass(subject, cls)) return false;
  if (cls?.formTeacherUsername === teacherUsername) return true;

  // 1. Direct match: teacher assigned to the exact canonical subject in this class
  const direct = await getAssignmentByTriplet({ teacherUsername, classId, subjectId });
  if (direct) return true;

  const assignments = await listAssignmentsByTeacher(teacherUsername);
  const classAssignments = assignments.filter((a) => a.classId === classId);
  if (classAssignments.length === 0) return false;

  // 2. Alias match: teacher assigned to one of the known alias subject IDs
  if (aliasIds.length > 0 && classAssignments.some((a) => aliasIds.includes(a.subjectId))) return true;

  // 3. Religious Studies broadening: if the teacher has ANY assignment in this class for a
  //    subject that is (or was) a religious studies variant, and the target subject is also
  //    religious studies, allow entry. This handles the case where the admin normalised
  //    both the IRS and CRS teachers to the same canonical subject ID.
  const allSubjects = await listSubjects();
  const classAssignedSubjectIds = new Set(classAssignments.map((a) => a.subjectId));
  const hasReligiousAssignment = [...classAssignedSubjectIds].some((assignedSubjId) => {
    const s = allSubjects.find((sub) => sub.id === assignedSubjId);
    return s && (s.name === RELIGIOUS_STUDIES_NAME || isReligiousStudiesAlias(s.originalName || s.name));
  });
  const targetSubject = allSubjects.find((sub) => sub.id === subjectId);
  const targetIsReligious = targetSubject && (targetSubject.name === RELIGIOUS_STUDIES_NAME || isReligiousStudiesAlias(targetSubject.originalName || targetSubject.name));
  if (hasReligiousAssignment && targetIsReligious) return true;

  return false;
}

teacherRouter.get(
  "/form-classes",
  asyncHandler(async (req, res) => {
    // 1. Try finding by formTeacherUsername field in classes
    let classes = await listClassesByFormTeacher(req.user.username);
    
    // 2. Fallback: If no classes found, check the teacher's own user record for formClassId
    if (classes.length === 0) {
      const user = await getUserByUsername(req.user.username);
      if (user && user.formClassId) {
        const cls = await getClassById(user.formClassId);
        if (cls) {
          classes = [cls];
        }
      }
    }
    
    return res.json({ classes });
  })
);

teacherRouter.get(
  "/profile",
  asyncHandler(async (req, res) => {
    const user = await getUserByUsername(req.user.username);
    if (!user) return res.status(404).json({ error: "Teacher profile not found" });
    return res.json({
      username: user.username,
      role: user.role,
      displayName: user.displayName || "",
      signatureUrl: user.signatureUrl || "",
      formClassId: user.formClassId || null
    });
  })
);

teacherRouter.post(
  "/profile",
  asyncHandler(async (req, res) => {
    const { displayName, signatureUrl } = req.body || {};
    const patch = {};
    if (displayName !== undefined) patch.displayName = String(displayName).trim();
    if (signatureUrl !== undefined) patch.signatureUrl = String(signatureUrl).trim();
    if (Object.keys(patch).length === 0) {
      return res.status(400).json({ error: "No profile changes provided" });
    }

    const updated = await updateUser(req.user.username, patch);
    return res.json({
      username: updated.username,
      role: updated.role,
      displayName: updated.displayName || "",
      signatureUrl: updated.signatureUrl || "",
      formClassId: updated.formClassId || null
    });
  })
);

teacherRouter.get(
  "/assignments",
  asyncHandler(async (req, res) => {
    const assignments = await listAssignmentsByTeacher(req.user.username);
    
    // Deduplicate by classId and subjectId
    const uniqueAssignments = new Map();
    for (const a of assignments) {
      const key = `${a.classId}-${a.subjectId}`;
      if (!uniqueAssignments.has(key)) {
        uniqueAssignments.set(key, a);
      }
    }

    const formClasses = await listClassesByFormTeacher(req.user.username);
    const primaryClasses = formClasses.filter((c) => {
      const level = normalizeLevel(c.level);
      return level === 'Primary' || level === 'Nursery';
    });

    if (primaryClasses.length > 0) {
      const allSubjects = await listSubjects();
      const nurserySubjects = allSubjects.filter((s) => normalizeLevel(s.level) === 'Nursery');
      const primarySubjects = allSubjects.filter((s) => normalizeLevel(s.level) === 'Primary');

      for (const cls of primaryClasses) {
        const isNur = normalizeLevel(cls.level) === 'Nursery';
        const targetSubjects = isNur && nurserySubjects.length > 0 ? nurserySubjects : primarySubjects;
        for (const subject of targetSubjects) {
          if (!isSubjectAvailableForClass(subject, cls)) continue;

          const key = `${cls.id}-${subject.id}`;
          if (!uniqueAssignments.has(key)) {
            uniqueAssignments.set(key, {
              id: `primary-auto-${cls.id}-${subject.id}`,
              role: req.user.role,
      teacherUsername: req.user.username,
              classId: cls.id,
              subjectId: subject.id,
              createdAt: new Date().toISOString()
            });
          }
        }
      }
    }
    
    const deduped = Array.from(uniqueAssignments.values());
    const enriched = await Promise.all(
      deduped.map(async (a) => {
        const [cls, subj] = await Promise.all([
          getClassById(a.classId), 
          getSubjectById(a.subjectId)
        ]);

        if (cls && subj && !isSubjectAvailableForClass(subj, cls)) return null;

        let finalSubject = subj;
        if (!finalSubject && a.subjectId && a.subjectId.length < 50) {
          // Fallback for legacy name-based IDs (no-op for normal IDs)
        }

        return {
          ...a,
          className: cls?.name || a.classId,
          level: cls?.level || "",
          subjectName: finalSubject?.name || a.subjectId
        };
      })
    );
    return res.json({ assignments: enriched.filter(Boolean) });
  })
);

teacherRouter.get(
  "/activities",
  asyncHandler(async (req, res) => {
    const { data: activities } = await SafeDatabase.query(
      "learningActivities",
      [["teacherUsername", "==", req.user.username]],
      { pageSize: 1000, orderBy: "createdAt", orderDirection: "desc" }
    );
    const enriched = await Promise.all(activities.map(async (activity) => {
      const [cls, subject, { data: submissions }] = await Promise.all([
        getClassById(activity.classId),
        getSubjectById(activity.subjectId),
        SafeDatabase.query("activitySubmissions", [["activityId", "==", activity.id]], { pageSize: 1000 })
      ]);
      const students = await Promise.all(submissions.map(async (submission) => {
        const student = await getStudentById(submission.studentId);
        return {
          studentId: submission.studentId,
          studentName: student ? `${student.firstName} ${student.lastName}` : submission.studentId,
          response: submission.response,
          status: submission.status,
          score: submission.score ?? null,
          feedback: submission.feedback || "",
          submittedAt: submission.submittedAt || null
        };
      }));
      return {
        ...activity,
        className: cls?.name || activity.classId,
        subjectName: subject?.name || activity.subjectId,
        submissions: students
      };
    }));
    return res.json({ activities: enriched });
  })
);

teacherRouter.post(
  "/activities",
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const type = String(body.type || "").toUpperCase();
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const description = typeof body.description === "string" ? body.description.trim() : "";
    const classId = String(body.classId || "").trim();
    const subjectId = String(body.subjectId || "").trim();
    const maxScore = Number(body.maxScore);
    if (!["ASSIGNMENT", "TEST"].includes(type)) {
      return res.status(400).json({ error: "Activity type must be ASSIGNMENT or TEST." });
    }
    if (!title || title.length > 150 || description.length > 10000 || !classId || !subjectId) {
      return res.status(400).json({ error: "A title, class, subject, and valid description are required." });
    }
    if (!Number.isFinite(maxScore) || maxScore < 1 || maxScore > 1000) {
      return res.status(400).json({ error: "Maximum score must be between 1 and 1000." });
    }
    let dueAt = null;
    if (body.dueAt) {
      const dueDate = new Date(body.dueAt);
      if (Number.isNaN(dueDate.getTime())) return res.status(400).json({ error: "Invalid activity deadline." });
      dueAt = dueDate.toISOString();
    }

    const [cls, subject, assignment, formClasses] = await Promise.all([
      getClassById(classId),
      getSubjectById(subjectId),
      getAssignmentByTriplet({ teacherUsername: req.user.username, classId, subjectId }),
      listClassesByFormTeacher(req.user.username)
    ]);
    const formClassAllowsSubject = formClasses.some((formClass) =>
      formClass.id === classId &&
      ["Primary", "Nursery"].includes(normalizeLevel(formClass.level)) &&
      normalizeLevel(subject?.level) === "Primary"
    );
    if (!cls || !subject) return res.status(404).json({ error: "Selected class or subject was not found." });
    if (!assignment && !formClassAllowsSubject) {
      return res.status(403).json({ error: "You are not assigned to teach this subject in the selected class." });
    }

    let questions = [];
    if (type === "TEST") {
      if (!Array.isArray(body.questions) || body.questions.length < 1 || body.questions.length > 50) {
        return res.status(400).json({ error: "A test must contain between 1 and 50 questions." });
      }
      questions = body.questions.map((question, index) => {
        const prompt = typeof question.prompt === "string" ? question.prompt.trim() : "";
        const options = Array.isArray(question.options)
          ? question.options.map((option) => String(option).trim()).filter(Boolean)
          : [];
        const correctAnswer = typeof question.correctAnswer === "string" ? question.correctAnswer.trim() : "";
        if (!prompt || prompt.length > 1000 || options.length < 2 || options.length > 6 || !options.includes(correctAnswer)) {
          const error = new Error(`Question ${index + 1} needs a prompt, 2-6 options, and a correct option.`);
          error.statusCode = 400;
          throw error;
        }
        return { id: `q${index + 1}`, prompt, options, correctAnswer };
      });
    }

    const activity = await SafeDatabase.createWithValidation(
      "learningActivities",
      {
        title,
        type,
        description,
        classId,
        subjectId,
        role: req.user.role,
      teacherUsername: req.user.username,
        dueAt,
        maxScore,
        questions,
        published: true
      },
      "learningActivity",
      { docId: randomUUID() }
    );
    return res.status(201).json({ activity: { ...activity, className: cls.name, subjectName: subject.name } });
  })
);

teacherRouter.post(
  "/activities/:activityId/submissions/:studentId/grade",
  asyncHandler(async (req, res) => {
    const activity = await SafeDatabase.getById("learningActivities", req.params.activityId);
    if (activity.teacherUsername !== req.user.username) {
      return res.status(404).json({ error: "Learning activity not found." });
    }
    if (activity.type !== "ASSIGNMENT") {
      return res.status(400).json({ error: "Online tests are graded automatically." });
    }
    const score = Number(req.body?.score);
    const feedback = typeof req.body?.feedback === "string" ? req.body.feedback.trim() : "";
    if (!Number.isFinite(score) || score < 0 || score > Number(activity.maxScore) || feedback.length > 5000) {
      return res.status(400).json({ error: `Score must be between 0 and ${activity.maxScore}; feedback must not exceed 5,000 characters.` });
    }
    const { data: submissions } = await SafeDatabase.query(
      "activitySubmissions",
      [["activityId", "==", activity.id], ["studentId", "==", req.params.studentId]],
      { pageSize: 1 }
    );
    if (!submissions.length) return res.status(404).json({ error: "Student submission not found." });
    const saved = await SafeDatabase.updateWithValidation(
      "activitySubmissions",
      submissions[0].id,
      { score, feedback, status: "GRADED", gradedAt: new Date().toISOString() },
      "activitySubmission"
    );
    return res.json({ success: true, submission: saved });
  })
);

teacherRouter.get(
  "/classes/:classId/students",
  asyncHandler(async (req, res) => {
    const { classId } = req.params;
    const querySession = String(req.query.session || "").trim();
    const queryTerm = String(req.query.term || "").trim();

    const [assignments, cls] = await Promise.all([
      listAssignmentsByTeacher(req.user.username),
      getClassById(classId)
    ]);
    const isSubjectTeacher = assignments.some((a) => a.classId === classId);
    const isFormTeacher = cls?.formTeacherUsername === req.user.username;

    const formClasses = await listClassesByFormTeacher(req.user.username);
    const hasPryNurFormClass = formClasses.some(c => c.level === "PRY" || c.level === "NUR");
    let isPryNurTeacher = hasPryNurFormClass;

    if (!isPryNurTeacher) {
      const assignedClassIds = [...new Set(assignments.map(a => a.classId))];
      for (const cid of assignedClassIds) {
        const c = await getClassById(cid);
        if (c && (c.level === "PRY" || c.level === "NUR")) {
          isPryNurTeacher = true;
          break;
        }
      }
    }

    const isPryNurClass = cls?.level === "PRY" || cls?.level === "NUR";
    const canAddStudents = isFormTeacher || (isPryNurTeacher && isPryNurClass);

    const isAdmin = req.user.role === Roles.ADMIN;
    if (!isSubjectTeacher && !isFormTeacher && !(isPryNurTeacher && isPryNurClass) && !isAdmin) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const schoolSettings = (!querySession || !queryTerm) ? await getSchoolSettings() : null;
    const session = querySession || String(schoolSettings?.currentSession || "").trim();
    const term = queryTerm || String(schoolSettings?.currentTerm || "").trim();

    const querySubjectId = String(req.query.subjectId || "").trim();
    let students = await listStudentsForSessionClass(classId, session, term);
    const allStudentsCount = students.length;

    let targetSubject = null;
    let subjectCategory = null;
    if (querySubjectId) {
      targetSubject = await getSubjectById(querySubjectId).catch(() => null);
      if (targetSubject) {
        subjectCategory = getSubjectCategory(targetSubject, cls?.level || cls?.name);
        students = students.filter((student) => isStudentEligibleForSubject(student, targetSubject, cls));
      }
    }

    const studentIds = students.map((student) => String(student.studentId || "")).filter(Boolean);

    const [remarks, releaseStatuses] = await Promise.all([
      studentIds.length ? listRemarksForStudents({ session, term, studentIds }) : [],
      studentIds.length ? listReleasesForClass({ session, term, studentIds }) : {}
    ]);

    const remarkMap = remarks.reduce((acc, remark) => {
      acc[remark.studentId] = remark.teacherRemark || "";
      return acc;
    }, {});

    const psychomotorMap = remarks.reduce((acc, remark) => {
      if (remark.psychomotor && typeof remark.psychomotor === "object") {
        acc[remark.studentId] = remark.psychomotor;
      }
      return acc;
    }, {});

    const enrichedStudents = students.map((student) => ({
      ...student,
      remark: remarkMap[student.studentId] || "",
      psychomotor: psychomotorMap[student.studentId] || {},
      released: !!releaseStatuses[student.studentId]
    }));

    return res.json({ 
      students: enrichedStudents, 
      class: cls, 
      canAddStudents,
      allStudentsCount,
      subject: targetSubject,
      subjectCategory
    });
  })
);

teacherRouter.get(
  "/classes/:classId/result-entry-status",
  asyncHandler(async (req, res) => {
    const { classId } = req.params;
    const cls = await getClassById(classId);
    if (!cls) return res.status(404).json({ error: "Class not found" });

    const isFormTeacher = cls.formTeacherUsername === req.user.username;
    if (!isFormTeacher && req.user.role !== Roles.ADMIN) {
      return res.status(403).json({ error: "Only the form teacher can view result entry status" });
    }

    const settings = (!req.query.session || !req.query.term) ? await getSchoolSettings() : null;
    const session = String(req.query.session || settings?.currentSession || "").trim();
    const term = String(req.query.term || settings?.currentTerm || "").trim();
    if (!session || !term) return res.status(400).json({ error: "Missing session/term" });

    const status = await buildResultEntryStatus({ cls, session, term });
    return res.json({ ...status, session, term });
  })
);

teacherRouter.post(
  "/scores",
  asyncHandler(async (req, res) => {
    const { session, term, classId, subjectId, scores } = req.body || {};
    if (!session || !term || !classId || !subjectId || !Array.isArray(scores))
      return res.status(400).json({ error: "Missing fields" });

    const schoolSettings = await getSchoolSettings();
    if (schoolSettings.resultEntryDeadline) {
      const deadline = new Date(schoolSettings.resultEntryDeadline);
      if (new Date() > deadline) {
        return res.status(403).json({ error: "Result entry is currently paused. The deadline has elapsed. Contact the administrator." });
      }
    }

    // Resolve canonical subject ID. For Religious Studies (IRS/CRS), this ensures
    // both the IRS teacher and the CRS teacher save under ONE canonical subjectId so
    // the broadsheet can display all students' scores under the same column.
    const resolvedSubject = await resolveScoreSubjectId(subjectId);
    const canEnter = await canTeacherEnterSubject({
      role: req.user.role,
      teacherUsername: req.user.username,
      classId: String(classId),
      subjectId: resolvedSubject.subjectId,
      aliasIds: [String(subjectId), ...resolvedSubject.aliasIds]
    });
    if (!canEnter) return res.status(403).json({ error: "Forbidden" });

    const locked = await isPublished({ classId: String(classId), session: String(session), term: String(term) });
    if (locked) return res.status(409).json({ error: "Results already published for this class" });

    // Save scores with the teacher's own subjectId (IRS or CRS), NOT the canonical.
    // The score key is unique per teacher's subject, preventing overwrites between
    // the IRS teacher and CRS teacher in the same class.
    const saveSubjectId = String(subjectId);

    const cls = await getClassById(classId);
    const isNursery = cls && normalizeLevel(cls.level) === "Nursery";

    // For Nursery subjects, fetch the subject to check its maxScore (50 or 100)
    let subjectMaxScore = 100;
    if (isNursery) {
      const subjectDoc = await getSubjectById(String(subjectId));
      subjectMaxScore = Number(subjectDoc?.maxScore) === 50 ? 50 : 100;
    }

    const writes = scores.map(async (s) => {
      const studentId = String(s.studentId || "");
      const ca1 = Number(s.ca1 || 0);
      const ca2 = Number(s.ca2 || 0);
      const exam = Number(s.exam || 0);
      if (!studentId) throw Object.assign(new Error("Missing studentId"), { statusCode: 400 });

      if ([ca1, ca2, exam].some((n) => !Number.isFinite(n) || n < 0)) {
        throw Object.assign(new Error("Scores must be non-negative numbers"), { statusCode: 400 });
      }

      if (isNursery) {
        if (ca1 > 0 || ca2 > 0) throw Object.assign(new Error("Nursery classes do not have CA scores"), { statusCode: 400 });
        if (exam > subjectMaxScore) throw Object.assign(new Error(`Exam score cannot exceed ${subjectMaxScore}`), { statusCode: 400 });
      } else {
        if (ca1 > 20 || ca2 > 20) throw Object.assign(new Error("CA score cannot exceed 20"), { statusCode: 400 });
        if (exam > 60) throw Object.assign(new Error("Exam score cannot exceed 60"), { statusCode: 400 });
      }

      const total = ca1 + ca2 + exam;
      if (total > subjectMaxScore && isNursery) throw Object.assign(new Error(`Total score cannot exceed ${subjectMaxScore}`), { statusCode: 400 });
      if (total > 100 && !isNursery) throw Object.assign(new Error("Total score cannot exceed 100"), { statusCode: 400 });

      await upsertNumericScore({
        session: String(session),
        term: String(term),
        classId: String(classId),
        studentId,
        subjectId: saveSubjectId,
        ca1,
        ca2,
        exam,
        enteredBy: req.user.username
      });
    });

    await Promise.all(writes);
    void logActivity({
      actor: req.user.username,
      role: req.user.role,
      action: "Entered numeric scores",
      details: { session: String(session), term: String(term), classId: String(classId), subjectId: saveSubjectId, recordCount: scores.length },
      resourceType: "numeric-scores",
      resourceId: `${session}_${term}_${classId}_${saveSubjectId}`
    }).catch((error) => console.error("Activity log failed:", error));
    return res.json({ ok: true });
  })
);

teacherRouter.post(
  "/traits",
  asyncHandler(async (req, res) => {
    const { session, term, classId, subjectId, ratings } = req.body || {};
    if (!session || !term || !classId || !subjectId || !Array.isArray(ratings))
      return res.status(400).json({ error: "Missing fields" });

    const resolvedSubject = await resolveScoreSubjectId(subjectId);
    const canEnter = await canTeacherEnterSubject({
      role: req.user.role,
      teacherUsername: req.user.username,
      classId: String(classId),
      subjectId: resolvedSubject.subjectId,
      aliasIds: [String(subjectId), ...resolvedSubject.aliasIds]
    });
    if (!canEnter) return res.status(403).json({ error: "Forbidden" });

    const locked = await isPublished({ classId: String(classId), session: String(session), term: String(term) });
    if (locked) return res.status(409).json({ error: "Results already published for this class" });

    const allowedRatings = new Set(Object.values(TraitRatings));

    const writes = ratings.map(async (r) => {
      const studentId = String(r.studentId || "");
      const rating = String(r.rating || "");
      if (!studentId) throw Object.assign(new Error("Missing studentId"), { statusCode: 400 });
      if (!allowedRatings.has(rating)) throw Object.assign(new Error("Invalid rating"), { statusCode: 400 });
      await upsertTraitScore({
        session: String(session),
        term: String(term),
        classId: String(classId),
        studentId,
        subjectId: String(subjectId),
        rating,
        enteredBy: req.user.username
      });
    });

    await Promise.all(writes);
    void logActivity({
      actor: req.user.username,
      role: req.user.role,
      action: "Entered trait ratings",
      details: { session: String(session), term: String(term), classId: String(classId), subjectId: String(subjectId), recordCount: ratings.length },
      resourceType: "trait-scores",
      resourceId: `${session}_${term}_${classId}_${subjectId}`
    }).catch((error) => console.error("Activity log failed:", error));
    return res.json({ ok: true });
  })
);

teacherRouter.post(
  "/remarks",
  asyncHandler(async (req, res) => {
    const { session, term, studentId, teacherRemark } = req.body || {};
    if (!session || !term || !studentId) return res.status(400).json({ error: "Missing fields" });
    
    // Authorization check: Teacher must be form teacher of the class
    const student = await getStudentById(studentId);
    if (!student) return res.status(404).json({ error: "Student not found" });
    const cls = await getClassById(student.classId);
    if (!cls || cls.formTeacherUsername !== req.user.username) {
      return res.status(403).json({ error: "Only the form teacher can add remarks" });
    }

    await setTeacherRemark({
      session: String(session),
      term: String(term),
      studentId: String(studentId),
      teacherRemark: teacherRemark ? String(teacherRemark) : "",
      setBy: req.user.username
    });
    void logActivity({
      actor: req.user.username,
      role: req.user.role,
      action: "Added teacher remark",
      details: { session: String(session), term: String(term), studentId: String(studentId) },
      resourceType: "teacher-remark",
      resourceId: String(studentId)
    }).catch((error) => console.error("Activity log failed:", error));
    return res.json({ ok: true });
  })
);

teacherRouter.post(
  "/classes/:classId/remarks/auto",
  asyncHandler(async (req, res) => {
    const { classId } = req.params;
    const { session: rawSession, term: rawTerm, overwrite } = req.body || {};

    const cls = await getClassById(classId);
    if (!cls) return res.status(404).json({ error: "Class not found" });
    const isFormTeacher = cls.formTeacherUsername === req.user.username;
    if (!isFormTeacher && req.user.role !== Roles.ADMIN) {
      return res.status(403).json({ error: "Only the form teacher can generate remarks" });
    }

    let session = String(rawSession || "").trim();
    let term = String(rawTerm || "").trim();
    if (!session || !term) {
      const schoolSettings = await getSchoolSettings();
      session = session || String(schoolSettings?.currentSession || "").trim();
      term = term || String(schoolSettings?.currentTerm || "").trim();
    }
    if (!session || !term) return res.status(400).json({ error: "Missing session/term" });

    const students = await listStudentsForSessionClass(classId, session, term);
    if (!students.length) return res.json({ ok: true, session, term, generated: [], skipped: [], total: 0 });

    const studentIds = students.map((s) => String(s.studentId || "")).filter(Boolean);
    const [existingRemarks, rows] = await Promise.all([
      listRemarksForStudents({ session, term, studentIds }),
      buildClassPerformanceRows({ cls, session, term })
    ]);

    const existingMap = new Map(
      existingRemarks.map((r) => [String(r.studentId || "").toLowerCase(), String(r.teacherRemark || "").trim()])
    );
    const performanceMap = new Map(rows.map((r) => [String(r.studentId || "").toLowerCase(), r]));

    const generated = [];
    const skipped = [];
    for (const student of students) {
      const studentId = String(student.studentId || "");
      if (!studentId) continue;
      const key = studentId.toLowerCase();
      const current = existingMap.get(key) || "";
      if (current && !overwrite) {
        skipped.push({ studentId, reason: "remark already exists" });
        continue;
      }
      const row = performanceMap.get(key);
      if (!row || !(Number(row.average) > 0)) {
        skipped.push({ studentId, reason: "no performance data yet" });
        continue;
      }
      const { teacherRemark } = generatedPerformanceRemarks(row, cls.level);
      await setTeacherRemark({
        session,
        term,
        studentId,
        teacherRemark,
        setBy: req.user.username
      });
      generated.push({ studentId, remark: teacherRemark });
    }

    void logActivity({
      actor: req.user.username,
      role: req.user.role,
      action: "Auto-generated teacher remarks",
      details: { session, term, classId: String(classId), generated: generated.length, skipped: skipped.length },
      resourceType: "teacher-remark",
      resourceId: String(classId)
    }).catch((error) => console.error("Activity log failed:", error));

    return res.json({ ok: true, session, term, generated, skipped, total: students.length });
  })
);

teacherRouter.post(
  "/psychomotor",
  asyncHandler(async (req, res) => {
    const { session, term, studentId, ratings } = req.body || {};
    if (!session || !term || !studentId || !ratings || typeof ratings !== "object") {
      return res.status(400).json({ error: "Missing fields" });
    }

    // Authorization check: Teacher must be form teacher of the student's class
    const student = await getStudentById(studentId);
    if (!student) return res.status(404).json({ error: "Student not found" });
    if (!student.classId) return res.status(400).json({ error: "Student record is missing classId" });
    const cls = await getClassById(student.classId);
    if (!cls || cls.formTeacherUsername !== req.user.username) {
      return res.status(403).json({ error: "Only the form teacher can record psychomotor skills" });
    }

    const cleaned = {};
    for (const skill of PsychomotorSkills) {
      const raw = ratings[skill.key];
      if (raw === undefined || raw === null || raw === "") continue;
      const value = Number(raw);
      if (!Number.isInteger(value) || value < 1 || value > 5) {
        return res.status(400).json({ error: `Invalid rating for ${skill.label}` });
      }
      cleaned[skill.key] = value;
    }

    await setPsychomotor({
      session: String(session),
      term: String(term),
      studentId: String(studentId),
      classId: String(student.classId),
      psychomotor: cleaned
    });
    void logActivity({
      actor: req.user.username,
      role: req.user.role,
      action: "Recorded psychomotor skills",
      details: { session: String(session), term: String(term), studentId: String(studentId), skillCount: Object.keys(cleaned).length },
      resourceType: "psychomotor",
      resourceId: String(studentId)
    }).catch((error) => console.error("Activity log failed:", error));
    return res.json({ ok: true, psychomotor: cleaned });
  })
);

teacherRouter.post(
  "/results/release",
  asyncHandler(async (req, res) => {
    const { session, term, studentId, released } = req.body || {};
    if (!session || !term || !studentId) return res.status(400).json({ error: "Missing fields" });

    // Authorization check: Teacher must be form teacher of the class
    const student = await getStudentById(studentId);
    if (!student) return res.status(404).json({ error: "Student not found" });
    if (!student.classId) return res.status(400).json({ error: "Student record is missing classId" });
    const cls = await getClassById(student.classId);
    if (!cls || cls.formTeacherUsername !== req.user.username) {
      return res.status(403).json({ error: "Only the form teacher can release results" });
    }

    const result = await setReleaseStatus({
      session: String(session),
      term: String(term),
      studentId: String(studentId),
      classId: student.classId,
      released: !!released
    });

    // Optional: Send email notification if released
    if (!!released) {
      (async () => {
        try {
          if (student.parentUsername) {
            const parent = await getUserByUsername(student.parentUsername);
            if (parent && parent.email) {
              await sendResultReleasedEmail({
                parentEmail: parent.email,
                parentName: parent.displayName,
                studentName: `${student.firstName} ${student.lastName}`,
                session: String(session),
                term: String(term)
              });
            }
          }
        } catch (err) {
          console.error("Failed to send release notification email:", err);
        }
      })();
    }

    void logActivity({
      actor: req.user.username,
      role: req.user.role,
      action: released ? "Released student result" : "Unreleased student result",
      details: { session: String(session), term: String(term), studentId: String(studentId), released: !!released },
      resourceType: "result-release",
      resourceId: String(studentId)
    }).catch((error) => console.error("Activity log failed:", error));

    return res.json(result);
  })
);

teacherRouter.post(
  "/results/release-all",
  asyncHandler(async (req, res) => {
    const { session, term, classId, released } = req.body || {};
    if (!session || !term || !classId) return res.status(400).json({ error: "Missing fields" });

    const cls = await getClassById(classId);
    if (!cls) return res.status(404).json({ error: "Class not found" });

    const isFormTeacher = cls.formTeacherUsername === req.user.username;
    if (!isFormTeacher && req.user.role !== Roles.ADMIN) {
      return res.status(403).json({ error: "Only the form teacher can release results" });
    }

    // Same barrier as printing: results can't be published to parents until
    // every subject teacher has entered their scores.
    if (!!released) {
      const status = await buildResultEntryStatus({ cls, session: String(session), term: String(term) }).catch((error) => {
        console.error("Result entry status check failed:", error?.message || error);
        return null;
      });
      if (status && !status.complete) {
        return res.status(409).json({
          error: "Results can't be published yet — some subject teachers haven't finished entering scores.",
          code: "RESULT_ENTRY_INCOMPLETE",
          pendingSubjects: status.pendingSubjects,
          totalSubjects: status.totalSubjects
        });
      }
    }

    const students = await listStudentsForSessionClass(classId, session, term);
    const studentIds = students.map((student) => String(student.studentId || "")).filter(Boolean);
    if (!studentIds.length) return res.json({ ok: true, updated: 0, released: !!released });

    await Promise.all(
      studentIds.map((studentId) =>
        setReleaseStatus({
          session: String(session),
          term: String(term),
          studentId,
          classId,
          released: !!released
        })
      )
    );

    void logActivity({
      actor: req.user.username,
      role: req.user.role,
      action: released ? "Released all class results" : "Unreleased all class results",
      details: { session: String(session), term: String(term), classId, count: studentIds.length, released: !!released },
      resourceType: "result-release",
      resourceId: String(classId)
    }).catch((error) => console.error("Activity log failed:", error));

    return res.json({ ok: true, updated: studentIds.length, released: !!released });
  })
);

teacherRouter.post(
  "/students",
  asyncHandler(async (req, res) => {
    const payload = validateStudentPayload(req.body || {});
    const cls = await getClassById(payload.classId);
    if (!cls) return res.status(404).json({ error: "Class not found" });

    const isFormTeacher = cls.formTeacherUsername === req.user.username;

    let isPryNurTeacher = false;
    const formClasses = await listClassesByFormTeacher(req.user.username);
    const hasPryNurFormClass = formClasses.some(c => c.level === "PRY" || c.level === "NUR");
    if (hasPryNurFormClass) {
      isPryNurTeacher = true;
    } else {
      const assignments = await listAssignmentsByTeacher(req.user.username);
      const assignedClassIds = [...new Set(assignments.map(a => a.classId))];
      for (const cid of assignedClassIds) {
        const c = await getClassById(cid);
        if (c && (c.level === "PRY" || c.level === "NUR")) {
          isPryNurTeacher = true;
          break;
        }
      }
    }
    const isPryNurClass = cls.level === "PRY" || cls.level === "NUR";

    const canAdd = isFormTeacher || (isPryNurTeacher && isPryNurClass);
    if (!canAdd) {
      return res.status(403).json({ error: "Forbidden: You are not authorized to enroll students in this class." });
    }

    const parentUsername = await generateParentUsername();
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    let parentPassword = "";
    for (let i = 0; i < 8; i++) {
      parentPassword += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const parentPasswordHash = await hashPassword(parentPassword);
    const studentId = await generateStudentId();

    await createStudentWithParent({
      student: {
        studentId,
        firstName: payload.firstName,
        lastName: payload.lastName,
        gender: payload.gender,
        classId: payload.classId,
        parentName: payload.parentName || "Parent/Guardian",
        parentEmail: payload.parentEmail,
        stream: payload.stream,
        subjectIds: payload.subjectIds || [],
        createdBy: req.user.username
      },
      parentUser: {
        username: parentUsername,
        email: payload.parentEmail,
        portal: "PARENT",
        role: Roles.PARENT,
        displayName: payload.parentName || `Parent of ${payload.firstName} ${payload.lastName}`.trim(),
        passwordHash: parentPasswordHash,
        studentId
      }
    });

    void logActivity({
      actor: req.user.username,
      role: req.user.role,
      action: "Enrolled new student",
      details: { studentId, firstName: payload.firstName, lastName: payload.lastName, classId: payload.classId },
      resourceType: "student",
      resourceId: studentId
    }).catch((error) => console.error("Activity log failed:", error));

    return res.status(201).json({ studentId, parentUsername, parentPassword });
  })
);

teacherRouter.put(
  "/students/:studentId",
  asyncHandler(async (req, res) => {
    const { studentId } = req.params;
    const patch = validateStudentUpdatePayload(req.body || {});
    const student = await getStudentById(studentId);
    if (!student) return res.status(404).json({ error: "Student not found" });

    const cls = await getClassById(student.classId);
    if (!cls) return res.status(404).json({ error: "Student class not found" });

    const isFormTeacher = cls.formTeacherUsername === req.user.username;
    const formClasses = await listClassesByFormTeacher(req.user.username);
    const hasPryNurFormClass = formClasses.some((c) => c.level === "PRY" || c.level === "NUR");
    let isPryNurTeacher = hasPryNurFormClass;

    if (!isPryNurTeacher) {
      const assignments = await listAssignmentsByTeacher(req.user.username);
      const assignedClassIds = [...new Set(assignments.map((a) => a.classId))];
      for (const cid of assignedClassIds) {
        const assignedClass = await getClassById(cid);
        if (assignedClass && (assignedClass.level === "PRY" || assignedClass.level === "NUR")) {
          isPryNurTeacher = true;
          break;
        }
      }
    }

    const isPryNurClass = cls.level === "PRY" || cls.level === "NUR";
    const canEdit = isFormTeacher || (isPryNurTeacher && isPryNurClass);
    if (!canEdit) {
      return res.status(403).json({ error: "Forbidden: You are not authorized to update this student." });
    }

    if (patch.classId && patch.classId !== student.classId) {
      return res.status(403).json({ error: "Changing student class is not allowed." });
    }

    const updated = await updateStudent(studentId, patch);
    void logActivity({
      actor: req.user.username,
      role: req.user.role,
      action: "Updated student details",
      details: { studentId, classId: student.classId, changes: Object.keys(patch) },
      resourceType: "student",
      resourceId: studentId
    }).catch((error) => console.error("Activity log failed:", error));

    return res.json(updated);
  })
);

teacherRouter.delete(
  "/students/:studentId",
  asyncHandler(async (req, res) => {
    const { studentId } = req.params;
    const student = await getStudentById(studentId);
    if (!student) return res.status(404).json({ error: "Student not found" });

    const cls = await getClassById(student.classId);
    if (!cls) return res.status(404).json({ error: "Student class not found" });

    const isFormTeacher = cls.formTeacherUsername === req.user.username;
    let isPryNurTeacher = false;
    
    // Check if pry/nur teacher
    const formClasses = await listClassesByFormTeacher(req.user.username);
    if (formClasses.some((c) => c.level === "PRY" || c.level === "NUR")) {
      isPryNurTeacher = true;
    } else {
      const assignments = await listAssignmentsByTeacher(req.user.username);
      const assignedClassIds = [...new Set(assignments.map((a) => a.classId))];
      for (const cid of assignedClassIds) {
        const assignedClass = await getClassById(cid);
        if (assignedClass && (assignedClass.level === "PRY" || assignedClass.level === "NUR")) {
          isPryNurTeacher = true;
          break;
        }
      }
    }

    const isPryNurClass = cls.level === "PRY" || cls.level === "NUR";
    const canEdit = isFormTeacher || (isPryNurTeacher && isPryNurClass);
    if (!canEdit) {
      return res.status(403).json({ error: "Forbidden: You are not authorized to delete this student." });
    }

    // Find parent user to delete as well
    const { data: parents } = await SafeDatabase.query(
      "users",
      [
        ["role", "==", Roles.PARENT],
        ["studentId", "==", studentId.toLowerCase().trim()]
      ],
      { pageSize: 10 }
    );
    
    for (const parent of parents) {
      await deleteUser(parent.username);
    }

    await deleteStudent(studentId);
    void logActivity({
      actor: req.user.username,
      role: req.user.role,
      action: "Deleted student",
      details: { studentId, classId: student.classId },
      resourceType: "student",
      resourceId: studentId
    }).catch((error) => console.error("Activity log failed:", error));

    return res.json({ success: true });
  })
);

teacherRouter.get(
  "/subjects",
  asyncHandler(async (req, res) => {
    // Both subject teachers and form masters might need this to list subjects
    const subjects = await listSubjects();
    return res.json({ subjects });
  })
);

teacherRouter.post(
  "/subjects",
  asyncHandler(async (req, res) => {
    const formClasses = await listClassesByFormTeacher(req.user.username);
    if (formClasses.length === 0) {
      return res.status(403).json({ error: "Only form masters can manage subjects" });
    }
    const { name, level, track } = req.body || {};
    if (!name || !level) return res.status(400).json({ error: "Missing name or level" });
    const created = await createSubject({ 
      name: String(name),
      level: String(level),
      track: track ? String(track) : null
    });
    void logActivity({
      actor: req.user.username,
      role: req.user.role,
      action: "Created subject",
      details: { name, level },
      resourceType: "subject",
      resourceId: created.id
    }).catch(console.error);
    return res.status(201).json(created);
  })
);

teacherRouter.delete(
  "/subjects/:id",
  asyncHandler(async (req, res) => {
    const formClasses = await listClassesByFormTeacher(req.user.username);
    if (formClasses.length === 0) {
      return res.status(403).json({ error: "Only form masters can manage subjects" });
    }
    const { id } = req.params;
    await deleteSubject(id);
    void logActivity({
      actor: req.user.username,
      role: req.user.role,
      action: "Deleted subject",
      details: { subjectId: id },
      resourceType: "subject",
      resourceId: id
    }).catch(console.error);
    return res.json({ success: true });
  })
);
