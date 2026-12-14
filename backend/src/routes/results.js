import express from "express";
import { Roles, PsychomotorSkills } from "../constants.js";
import { authRequired } from "../middleware/auth.js";
import { asyncHandler } from "../http.js";
import { getClassById } from "../repos/classes.js";
import { listStudentsByClass, listStudentsForSessionClass, getStudentById } from "../repos/students.js";
import { listScoresForClass, listScoresForStudent, listScoresForStudentSession } from "../repos/scores.js";
import { getGradingScale, getTermMeta, getSchoolSettings } from "../repos/config.js";
import { gradeForTotal, numericBroadsheet, traitSheet, generatedPerformanceRemarks } from "../compute.js";
import { getRemarks } from "../repos/remarks.js";
import { getPublish } from "../repos/publishes.js";
import { listAssignmentsByTeacher } from "../repos/assignments.js";
import { getUserByUsername } from "../repos/users.js";
import { getReleaseStatus } from "../repos/releases.js";
import { sendResultReleasedEmail } from "../services/email.js";
import { subjectsForClass, buildResultEntryStatus } from "../services/classPerformance.js";

export const resultsRouter = express.Router();

resultsRouter.use(authRequired);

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

/**
 * Printing barrier: only a class's form teacher is blocked from generating
 * report cards until every subject teacher has entered all of their results.
 * Admins, parents and students are never blocked. Returns a 409 payload when
 * printing must be withheld, or null when it may proceed.
 */
async function resultEntryBarrier(req, cls, session, term) {
  if (req.user.role !== Roles.TEACHER) return null;
  if (cls.formTeacherUsername !== req.user.username) return null;

  const status = await buildResultEntryStatus({ cls, session, term }).catch((error) => {
    console.error("Result entry status check failed:", error?.message || error);
    return null;
  });
  if (!status || status.complete) return null;

  const names = status.pendingSubjects.map((subject) => subject.subjectName);
  const preview = names.slice(0, 4).join(", ");
  const extra = names.length > 4 ? ` and ${names.length - 4} more` : "";
  return {
    error: `Results can't be printed yet: ${status.pendingSubjects.length} subject${status.pendingSubjects.length === 1 ? "" : "s"} still have missing scores (${preview}${extra}). Wait until every subject teacher has entered their results.`,
    code: "RESULT_ENTRY_INCOMPLETE",
    pendingSubjects: status.pendingSubjects,
    totalSubjects: status.totalSubjects
  };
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
      // Average the normalized per-term percentages, not the raw subject totals,
      // so the session figure is a comparable 0-100 percentage.
      const termAverages = [
        ...cumulative.previousTerms.map((r) => Number(r.average) || 0),
        Number(row.average) || 0
      ];
      if (termAverages.length > 0) {
        const sum = termAverages.reduce((a, b) => a + b, 0);
        cumulative.sessionTotal = Number(sum.toFixed(2));
        cumulative.sessionAverage = Number((sum / termAverages.length).toFixed(2));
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

    // The score-entry screen reuses this endpoint to prefill marks, so it opts
    // out of the printing barrier explicitly.
    if (req.query.scope !== "score-entry") {
      const barrier = await resultEntryBarrier(req, cls, String(session), String(term));
      if (barrier) return res.status(409).json(barrier);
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

    const barrier = await resultEntryBarrier(req, cls, String(session), String(term));
    if (barrier) return res.status(409).json(barrier);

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

    const barrier = await resultEntryBarrier(req, cls, String(session), String(term));
    if (barrier) return res.status(409).json(barrier);

    return res.json(await buildStudentReport({
      student,
      cls,
      session: String(session),
      term: String(term)
    }));
  })
);
