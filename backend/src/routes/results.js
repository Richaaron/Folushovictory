import express from "express";
import { Roles, PsychomotorSkills } from "../constants.js";
import { authRequired } from "../middleware/auth.js";
import { asyncHandler } from "../http.js";
import { getClassById } from "../repos/classes.js";
import { listStudentsByClass, listStudentsForSessionClass, getStudentById } from "../repos/students.js";
import { listScoresForClass, listScoresForStudent, listScoresForStudentSession } from "../repos/scores.js";
import { getGradingScale, getTermMeta, getSchoolSettings } from "../repos/config.js";
import { gradeForTotal, numericBroadsheet, traitSheet } from "../compute.js";
import { listSubjects, getSubjectById } from "../repos/subjects.js";
import { getRemarks } from "../repos/remarks.js";
import { getPublish } from "../repos/publishes.js";
import { listAssignmentsByTeacher } from "../repos/assignments.js";
import { getUserByUsername } from "../repos/users.js";
import { getReleaseStatus } from "../repos/releases.js";
import { sendResultReleasedEmail } from "../services/email.js";
import { isReligiousStudiesAlias, mergeCanonicalSubjects, normalizeLevel, RELIGIOUS_STUDIES_NAME } from "../subjectAliases.js";
import { isSubjectAvailableForClass } from "../subjectEligibility.js";

export const resultsRouter = express.Router();

resultsRouter.use(authRequired);

async function subjectsForClass(cls) {
  if (Array.isArray(cls.subjectIds) && cls.subjectIds.length) {
    const subjectIds = cls.subjectIds.map((id) => String(id || "").trim()).filter(Boolean);
    const subs = await Promise.all(subjectIds.map(async (id) => {
      try {
        return await getSubjectById(id);
      } catch (error) {
        console.error(`Failed to load subject ${id}:`, error?.message || error);
        return null;
      }
    }));
    const selectedSubjects = subs
      .filter((subject) => subject && isSubjectAvailableForClass(subject, cls))
      .map((s) => ({ id: s.id, name: s.name, originalName: s.originalName || s.name, track: s.track || null, level: s.level || null, maxScore: s.maxScore }));
    const needsReligiousLookup = selectedSubjects.some((subject) =>
      subject.name === RELIGIOUS_STUDIES_NAME ||
      isReligiousStudiesAlias(subject.originalName || subject.name)
    );
    if (needsReligiousLookup) {
      const all = await listSubjects();
      const selectedIds = new Set(selectedSubjects.map((subject) => subject.id));
      for (const selected of selectedSubjects) {
        if (selected.name !== RELIGIOUS_STUDIES_NAME && !isReligiousStudiesAlias(selected.originalName || selected.name)) continue;
        const selectedLevel = normalizeLevel(selected.level);
        const selectedTrack = selectedLevel === "SSS" ? (selected.track || "General") : (selected.track || "");
        all.forEach((subject) => {
          const subjectLevel = normalizeLevel(subject.level);
          const subjectTrack = subjectLevel === "SSS" ? (subject.track || "General") : (subject.track || "");
          const relatedReligious =
            subjectLevel === selectedLevel &&
            subjectTrack === selectedTrack &&
            (subject.name === RELIGIOUS_STUDIES_NAME || isReligiousStudiesAlias(subject.originalName || subject.name));
          if (relatedReligious && isSubjectAvailableForClass(subject, cls) && !selectedIds.has(subject.id)) {
            selectedSubjects.push({ id: subject.id, name: subject.name, originalName: subject.originalName || subject.name, track: subject.track || null, level: subject.level || null, maxScore: subject.maxScore });
            selectedIds.add(subject.id);
          }
        });
      }
    }
    return mergeCanonicalSubjects(selectedSubjects);
  }

  let all = [];
  try {
    all = await listSubjects();
  } catch (error) {
    console.error("Failed to list subjects for class:", error?.message || error);
  }
  let levelFilter = normalizeLevel(cls.level);

  const nurserySubjects = all.filter((s) => normalizeLevel(s.level) === "Nursery");
  let filtered = all.filter((s) => {
    const sLevel = normalizeLevel(s.level);
    if (levelFilter === "Nursery") {
      return nurserySubjects.length > 0 ? sLevel === "Nursery" : sLevel === "Primary";
    }
    return sLevel === levelFilter;
  });

  if (levelFilter === "SSS" && cls.track) {
    filtered = filtered.filter((s) => s.track === "General" || s.track === cls.track);
  }

  filtered = filtered.filter((subject) => isSubjectAvailableForClass(subject, cls));

  return mergeCanonicalSubjects(filtered.map((s) => ({ id: s.id, name: s.name, track: s.track || null, level: s.level || null, maxScore: s.maxScore })));

}

function generatedPerformanceRemarks(result, level) {
  const average = Number(result?.average);
  const isNursery = normalizeLevel(level || '') === 'Nursery';

  if (!Number.isFinite(average) || average <= 0) {
    return {
      teacherRemark: "Performance remark will be available when the student's scores have been completed.",
      principalRemark: "Academic performance is awaiting complete score entry and verification."
    };
  }

  if (isNursery) {
    if (average >= 80) return {
      teacherRemark: "An outstanding performance! This child is doing wonderfully and shows excellent understanding.",
      principalRemark: "A brilliant result. This young learner is highly commended for excellent academic performance."
    };
    if (average >= 70) return {
      teacherRemark: "A very good performance. This child is making great progress and should keep up the great work!",
      principalRemark: "A commendable result. The child is encouraged to keep up the great effort."
    };
    if (average >= 60) return {
      teacherRemark: "A good performance. This child is doing well and can improve even further with consistent effort.",
      principalRemark: "A good result. More consistent practice and engagement will help this child excel."
    };
    if (average >= 50) return {
      teacherRemark: "A fair performance. This child needs more attention, practice, and encouragement at home.",
      principalRemark: "A satisfactory result. The child is advised to spend more time practicing and learning."
    };
    if (average >= 40) return {
      teacherRemark: "Below expectation. More dedicated engagement, guided practice, and parental support is encouraged.",
      principalRemark: "The child requires closer guidance and support to improve academic performance."
    };
    return {
      teacherRemark: "This child needs urgent support. Please work closely with the teacher to provide extra help and encouragement.",
      principalRemark: "Urgent academic support is required. The child will benefit greatly from close guidance and parental involvement."
    };
  }

  if (average >= 90) {
    return {
      teacherRemark: "An outstanding performance. The student has shown excellent mastery and should keep up this exceptional standard.",
      principalRemark: "A distinguished result. The student is highly commended for excellent academic performance."
    };
  }

  if (average >= 80) {
    return {
      teacherRemark: "An excellent result. The student is focused, consistent, and should maintain this impressive performance.",
      principalRemark: "A very commendable performance. The student should continue with the same level of commitment."
    };
  }

  if (average >= 70) {
    return {
      teacherRemark: "A very good performance. The student has done well and can achieve even more with steady effort.",
      principalRemark: "A strong result. The student is encouraged to work harder for greater excellence."
    };
  }

  if (average >= 60) {
    return {
      teacherRemark: "A good performance. The student should pay closer attention to weaker subjects and keep improving.",
      principalRemark: "A good result. More consistent study will help the student reach a higher standard."
    };
  }

  if (average >= 50) {
    return {
      teacherRemark: "A fair performance. The student needs more concentration, regular practice, and closer supervision.",
      principalRemark: "A satisfactory result, but there is clear room for improvement through greater effort."
    };
  }

  if (average >= 40) {
    return {
      teacherRemark: "Performance is below expectation. The student should revise regularly and seek help in difficult subjects.",
      principalRemark: "The student is advised to improve study habits and work closely with teachers for better results."
    };
  }

  return {
    teacherRemark: "Performance requires urgent improvement. The student needs serious attention, guided study, and consistent practice.",
    principalRemark: "This result calls for urgent academic support. The student should be closely guided for improvement."
  };
}

function feeStatusForStudent(student) {
  const rawStatus = String(student.feeStatus || student.paymentStatus || "").trim().toLowerCase();
  const balance = Number(
    student.feeBalance ??
    student.balanceDue ??
    student.outstandingBalance ??
    student.amountOwed ??
    0
  );
  const explicitlyOwing =
    student.owesFees === true ||
    student.feesOwed === true ||
    student.feesCleared === false ||
    ["owing", "owed", "unpaid", "pending", "outstanding", "balance"].includes(rawStatus);
  const owesFees = explicitlyOwing || (Number.isFinite(balance) && balance > 0);

  return {
    owesFees,
    label: owesFees ? "Owing Fees" : "Fees Cleared",
    amount: Number.isFinite(balance) ? balance : 0
  };
}

async function canAccessClassReports(req, cls) {
  if (req.user.role === Roles.ADMIN) return true;
  if (req.user.role !== Roles.TEACHER) return false;
  return cls.formTeacherUsername === req.user.username;
}

async function optionalResult(label, loader, fallback = null) {
  try {
    return await loader();
  } catch (error) {
    console.error(`${label} failed:`, error?.message || error);
    return fallback;
  }
}

async function resolveReportTermParams(session, term) {
  if (session && term) return { session, term };
  const schoolSettings = await getSchoolSettings();
  return {
    session: session || String(schoolSettings.currentSession || '').trim(),
    term: term || String(schoolSettings.currentTerm || '').trim()
  };
}

/**
 * For a historical session, a student may have since moved to a new class.
 * Resolve the class they actually belonged to for that session (via their
 * stored scores) so past reports load correctly. Falls back to the student's
 * current class when the session is current or no historical scores exist.
 */
async function resolveReportClass(cls, student, session) {
  if (!session) return cls;
  const schoolSettings = await getSchoolSettings();
  const activeSession = String(schoolSettings?.currentSession || "").trim();
  if (!activeSession || session === activeSession) return cls;

  const scores = await listScoresForStudentSession({ session, studentId: student.studentId }).catch(() => []);
  const counts = new Map();
  for (const score of scores) {
    const classId = String(score.classId || "").trim();
    if (!classId) continue;
    counts.set(classId, (counts.get(classId) || 0) + 1);
  }
  if (counts.size === 0 || counts.has(String(cls.id))) return cls;

  let bestClassId = null;
  let bestCount = -1;
  for (const [classId, count] of counts) {
    if (count > bestCount) {
      bestCount = count;
      bestClassId = classId;
    }
  }
  if (!bestClassId) return cls;

  const historicalClass = await getClassById(bestClassId).catch(() => null);
  return historicalClass || cls;
}

async function buildStudentReport({ student, cls, session, term }) {
  const targetClassId = String(cls.id);
  const [subjects, scale, remarks, meta, publish, school, release] = await Promise.all([
    optionalResult(`Report subjects load for ${student.studentId}`, () => subjectsForClass(cls), []),
    optionalResult(`Report grading scale load for ${student.studentId}`, () => getGradingScale(), null),
    optionalResult(`Report remarks load for ${student.studentId}`, () => getRemarks({ session, term, studentId: student.studentId }), null),
    optionalResult(`Report term metadata load for ${student.studentId}`, () => getTermMeta({ session, term }), null),
    optionalResult(`Report publish status load for ${student.studentId}`, () => getPublish({ classId: targetClassId, session, term }), null),
    optionalResult(`Report school settings load for ${student.studentId}`, () => getSchoolSettings(), {}),
    optionalResult(`Report release status load for ${student.studentId}`, () => getReleaseStatus({ session, term, studentId: student.studentId }), { released: false })
  ]);

  let formTeacher = null;
  if (cls.formTeacherUsername) {
    formTeacher = await optionalResult(
      `Form teacher lookup for ${cls.formTeacherUsername}`,
      () => getUserByUsername(cls.formTeacherUsername),
      null
    );
  }

  let row;
  let cumulative = null;
  let totalStudents = 0;

  const studentsInClass = await optionalResult(
    `Class students load for report ${student.studentId}`,
    () => listStudentsForSessionClass(targetClassId, session, term),
    [student]
  );
  totalStudents = studentsInClass.length;

  const scores = await optionalResult(
    `Numeric scores load for ${student.studentId}`,
    () => listScoresForClass({ session, term, classId: targetClassId }),
    []
  );
  const scoresByKey = new Map(scores.map((s) => [`${s.studentId}_${s.subjectId}`, s]));
  const sheet = numericBroadsheet({ students: studentsInClass, subjects, scoresByKey, scale, level: cls.level });
  row = sheet.students.find((s) => s.studentId === student.studentId);

  if (row) {
    const overall = gradeForTotal(Number(row.average || 0), scale);
    row.overallGrade = overall.letter || "";
    row.overallGradeRemark = overall.remark || "";
  }

  if (term === "2nd" || term === "3rd") {
    const termsToFetch = term === "2nd" ? ["1st"] : ["1st", "2nd"];
    const prevResults = await Promise.all(termsToFetch.map(async (previousTerm) => {
      const pScores = await optionalResult(
        `Previous term ${previousTerm} scores load for ${student.studentId}`,
        () => listScoresForClass({ session, term: previousTerm, classId: targetClassId }),
        []
      );
      const pScoresByKey = new Map(pScores.map((s) => [`${s.studentId}_${s.subjectId}`, s]));
      const pSheet = numericBroadsheet({ students: studentsInClass, subjects, scoresByKey: pScoresByKey, scale, level: cls.level });
      return { term: previousTerm, result: pSheet.students.find((s) => s.studentId === student.studentId) };
    }));

    cumulative = {
      previousTerms: prevResults.filter((r) => !!r.result).map((r) => ({
        term: r.term,
        total: r.result.total,
        average: r.result.average
      }))
    };

    if (cumulative.previousTerms.length > 0 && row) {
      const allTotals = [...cumulative.previousTerms.filter((r) => r.total !== undefined).map((r) => r.total), row.total];
      if (allTotals.length > 0) {
        cumulative.sessionTotal = allTotals.reduce((a, b) => a + b, 0);
        cumulative.sessionAverage = (cumulative.sessionTotal / allTotals.length).toFixed(2);
      }
    }
  }

  const autoRemarks = generatedPerformanceRemarks(row, cls.level);
  const feeStatus = feeStatusForStudent(student);

  return {
    school,
    formTeacher: formTeacher
      ? {
          displayName: formTeacher.displayName || formTeacher.username,
          signatureUrl: formTeacher.signatureUrl || ""
        }
      : null,
    released: release.released,
    cumulative,
    feeStatus,
    class: { id: cls.id, name: cls.name, level: cls.level, track: cls.track || null, assessmentType: cls.assessmentType },
    student: {
      studentId: student.studentId,
      firstName: student.firstName,
      lastName: student.lastName,
      gender: student.gender || "",
      feeStatus
    },
    session,
    term,
    published: Boolean(publish),
    totalStudents,
    resumptionDate: meta?.resumptionDate || "",
    teacherRemark: remarks?.teacherRemark || autoRemarks.teacherRemark,
    principalRemark: remarks?.principalRemark || autoRemarks.principalRemark,
    psychomotor: remarks?.psychomotor && Object.keys(remarks.psychomotor).length ? remarks.psychomotor : {},
    psychomotorSkills: PsychomotorSkills,
    result: row
  };
}

resultsRouter.get(
  "/class/:classId/broadsheet",
  asyncHandler(async (req, res) => {
    const { classId } = req.params;
    const { session: rawSession, term: rawTerm } = req.query;
    const { session, term } = await resolveReportTermParams(rawSession, rawTerm);
    if (!session || !term) return res.status(400).json({ error: "Missing session/term" });

    const cls = await getClassById(classId);
    if (!cls) return res.status(404).json({ error: "Class not found" });
    if (req.user.role !== Roles.ADMIN) {
      if (req.user.role !== Roles.TEACHER) return res.status(403).json({ error: "Forbidden" });
      const assignments = await listAssignmentsByTeacher(req.user.username);
      const isSubjectTeacher = assignments.some((a) => a.classId === classId);
      const isFormTeacher = cls.formTeacherUsername === req.user.username;
      if (!isSubjectTeacher && !isFormTeacher) return res.status(403).json({ error: "Forbidden" });
    }

    const [students, subjects, scores, scale, publish, school] = await Promise.all([
      optionalResult("Broadsheet students load", () => listStudentsForSessionClass(classId, session, term), []),
      optionalResult("Broadsheet subjects load", () => subjectsForClass(cls), []),
      optionalResult("Broadsheet scores load", () => listScoresForClass({ session: String(session), term: String(term), classId }), []),
      optionalResult("Broadsheet grading scale load", () => getGradingScale(), null),
      optionalResult("Broadsheet publish status load", () => getPublish({ classId, session: String(session), term: String(term) }), null),
      optionalResult("Broadsheet school settings load", () => getSchoolSettings(), {})
    ]);

    const scoresByKey = new Map(scores.map((s) => [`${s.studentId}_${s.subjectId}`, s]));
    const sheet = numericBroadsheet({ students, subjects, scoresByKey, scale, level: cls.level });

    return res.json({
      school,
      class: { id: cls.id, name: cls.name, level: cls.level, track: cls.track || null, assessmentType: cls.assessmentType },
      session: String(session),
      term: String(term),
      published: Boolean(publish),
      ...sheet
    });
  })
);

resultsRouter.get(
  "/class/:classId/report-students",
  asyncHandler(async (req, res) => {
    const { classId } = req.params;
    const cls = await getClassById(classId);
    if (!cls) return res.status(404).json({ error: "Class not found" });
    if (!(await canAccessClassReports(req, cls))) return res.status(403).json({ error: "Forbidden" });

    const students = await listStudentsForSessionClass(cls.id, req.query.session || "", req.query.term || "");
    return res.json({
      class: { id: cls.id, name: cls.name, level: cls.level, track: cls.track || null, assessmentType: cls.assessmentType },
      students: students.map((student) => ({
        studentId: student.studentId,
        firstName: student.firstName,
        lastName: student.lastName,
        gender: student.gender || "",
        feeStatus: feeStatusForStudent(student)
      }))
    });
  })
);

resultsRouter.post(
  "/class/:classId/bulk-reports",
  asyncHandler(async (req, res) => {
    const { classId } = req.params;
    const { session, term, studentIds } = req.body || {};
    if (!session || !term || !Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ error: "Missing session, term, or selected students" });
    }

    const cls = await getClassById(classId);
    if (!cls) return res.status(404).json({ error: "Class not found" });
    if (!(await canAccessClassReports(req, cls))) return res.status(403).json({ error: "Forbidden" });

    const selectedIds = [...new Set(studentIds.map((id) => String(id).trim()).filter(Boolean))];
    // Fetch ALL students who had scores for this session+term in this class (includes promoted students)
    const studentsInClass = await optionalResult(
      "Bulk reports class students load",
      () => listStudentsForSessionClass(classId, session, term),
      []
    );
    // Also fetch any selectedIds that might not be in current or historical roster (extra safety)
    const foundIds = new Set(studentsInClass.map((s) => s.studentId));
    const missingIds = selectedIds.filter((id) => !foundIds.has(id));
    const extraStudents = (
      await Promise.all(missingIds.map((id) => getStudentById(id).catch(() => null)))
    ).filter(Boolean);
    const allStudents = [...studentsInClass, ...extraStudents];
    const selectedStudents = allStudents.filter((student) => selectedIds.includes(student.studentId));

    const reportResults = [];
    const BATCH_SIZE = 5;
    for (let i = 0; i < selectedStudents.length; i += BATCH_SIZE) {
      const batch = selectedStudents.slice(i, i + BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map(async (student) => {
          try {
            return {
              ok: true,
              report: await buildStudentReport({
                student,
                cls,
                session: String(session),
                term: String(term)
              })
            };
          } catch (error) {
            console.error(`Bulk report failed for ${student.studentId}:`, error?.message || error);
            return {
              ok: false,
              error: {
                studentId: student.studentId,
                studentName: `${student.lastName || ""} ${student.firstName || ""}`.trim(),
                error: error?.message || "Failed to build report"
              }
            };
          }
        })
      );
      reportResults.push(...batchResults);
    }

    const reports = reportResults.filter((item) => item.ok).map((item) => item.report);
    const failed = reportResults.filter((item) => !item.ok).map((item) => item.error);

    return res.json({
      class: { id: cls.id, name: cls.name, level: cls.level, track: cls.track || null, assessmentType: cls.assessmentType },
      session: String(session),
      term: String(term),
      reports,
      failed,
      feesCleared: reports.filter((report) => !report.feeStatus?.owesFees),
      feesOwing: reports.filter((report) => report.feeStatus?.owesFees)
    });
  })
);

resultsRouter.post(
  "/class/:classId/notify-parents",
  asyncHandler(async (req, res) => {
    const { classId } = req.params;
    const { session, term, studentIds } = req.body || {};
    if (!session || !term || !Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ error: "Missing session, term, or selected students" });
    }

    const cls = await getClassById(classId);
    if (!cls) return res.status(404).json({ error: "Class not found" });
    if (!(await canAccessClassReports(req, cls))) return res.status(403).json({ error: "Forbidden" });

    const selectedIds = [...new Set(studentIds.map((id) => String(id).trim()).filter(Boolean))];
    const studentsInClass = await listStudentsByClass(classId);
    const selectedStudents = studentsInClass.filter((student) => selectedIds.includes(student.studentId));

    const sent = [];
    const skipped = [];
    const failed = [];

    for (const student of selectedStudents) {
      let parentEmail = student.parentEmail || "";
      let parentName = student.parentName || "Parent";

      if (!parentEmail && student.parentUsername) {
        const parent = await optionalResult(
          `Parent lookup for ${student.studentId}`,
          () => getUserByUsername(student.parentUsername),
          null
        );
        parentEmail = parent?.email || "";
        parentName = parent?.displayName || parentName;
      }

      if (!parentEmail) {
        skipped.push({
          studentId: student.studentId,
          studentName: `${student.lastName || ""} ${student.firstName || ""}`.trim(),
          reason: "No parent email found"
        });
        continue;
      }

      try {
        await sendResultReleasedEmail({
          parentEmail,
          parentName,
          studentName: `${student.firstName || ""} ${student.lastName || ""}`.trim(),
          session: String(session),
          term: String(term)
        });
        sent.push({
          studentId: student.studentId,
          studentName: `${student.lastName || ""} ${student.firstName || ""}`.trim(),
          parentEmail
        });
      } catch (error) {
        failed.push({
          studentId: student.studentId,
          studentName: `${student.lastName || ""} ${student.firstName || ""}`.trim(),
          parentEmail,
          error: error?.message || "Failed to send email"
        });
      }
    }

    return res.json({
      ok: failed.length === 0,
      selected: selectedStudents.length,
      sent,
      skipped,
      failed
    });
  })
);

resultsRouter.get(
  "/student/:studentId/report",
  asyncHandler(async (req, res) => {
    const { studentId } = req.params;
    const { session: rawSession, term: rawTerm } = req.query;
    const { session, term } = await resolveReportTermParams(rawSession, rawTerm);
    if (!session || !term) return res.status(400).json({ error: "Missing session/term" });

    const student = await getStudentById(studentId);
    if (!student) return res.status(404).json({ error: "Student not found" });

    if (req.user.role === Roles.PARENT || req.user.role === Roles.STUDENT) {
      if (!req.user.studentId || String(req.user.studentId).toLowerCase() !== String(studentId).toLowerCase()) {
        return res.status(403).json({ error: "Forbidden" });
      }
    }

    let cls = await getClassById(student.classId);
    if (!cls) return res.status(404).json({ error: "Class not found" });

    if (req.user.role === Roles.TEACHER) {
      const assignments = await listAssignmentsByTeacher(req.user.username);
      const assignedToClass = assignments.some((a) => a.classId === student.classId);
      const isFormTeacher = cls.formTeacherUsername === req.user.username;
      if (!assignedToClass && !isFormTeacher) return res.status(403).json({ error: "Forbidden" });
    }

    cls = await resolveReportClass(cls, student, String(session));

    return res.json(await buildStudentReport({
      student,
      cls,
      session: String(session),
      term: String(term)
    }));
  })
);
