import { isStudentEligibleForSubject } from "./subjectEligibility.js";
import { normalizeLevel } from "./subjectAliases.js";

export function gradeForTotal(total, scale) {
  const grades = Array.isArray(scale?.grades) ? scale.grades : [];
  for (const g of grades) {
    const min = Number(g.min);
    const max = Number(g.max);
    if (Number.isFinite(min) && Number.isFinite(max) && total >= min && total <= max) {
      return { letter: String(g.letter || ""), remark: String(g.remark || "") };
    }
  }
  return { letter: "", remark: "" };
}

export function computePositions(items) {
  const sorted = [...items].sort((a, b) => b.average - a.average);
  let lastAvg = null;
  let lastPos = 0;
  return sorted.map((x, idx) => {
    if (lastAvg === null || x.average !== lastAvg) {
      lastPos = idx + 1;
      lastAvg = x.average;
    }
    return { ...x, position: lastPos };
  });
}

export function computeSubjectPositions(items) {
  const sorted = [...items].sort((a, b) => b.total - a.total);
  let lastTotal = null;
  let lastPos = 0;
  return sorted.map((x, idx) => {
    if (lastTotal === null || x.total !== lastTotal) {
      lastPos = idx + 1;
      lastTotal = x.total;
    }
    return { ...x, subjectPosition: lastPos };
  });
}

export function numericBroadsheet({ students, subjects, scoresByKey, scale, level }) {
  const subjectIds = subjects.map((s) => s.id);
  const normalizeLevel = (value) => {
    const normalized = String(value || '').trim().toUpperCase()
    if (['NUR', 'PRE NURSERY', 'NURSERY 1', 'NURSERY 2'].includes(normalized) || normalized.includes('NURSERY')) return 'Nursery'
    if (['PRY', 'PRIMARY'].includes(normalized)) return 'Primary'
    if (normalized.startsWith('JSS') || normalized.includes('JUNIOR SECONDARY') || normalized.startsWith('JR')) return 'JSS'
    if (normalized.startsWith('SSS') || normalized.includes('SENIOR SECONDARY') || normalized.startsWith('SR')) return 'SSS'
    return normalized
  }

  const l = normalizeLevel(level);
  const isSSS = l === 'SSS';
  const isNursery = l === 'Nursery';
  const isSecondary = l === 'JSS' || l === 'SSS';

  // Step 1: Compute basic rows with totals and averages
  const rows = students.map((st) => {
    const hasExplicitSelection = Array.isArray(st.subjectIds) && st.subjectIds.length > 0;
    const studentSubjects = subjects.filter((sub) => {
      const scoreSubjectIds = [sub.id, ...(sub.aliasIds || [])].filter(Boolean);
      const hasRecord = scoreSubjectIds.some((id) => scoresByKey.has(`${st.id}_${id}`));
      // A subject with no recorded score is treated as not offered (or not yet
      // entered). Keeping it would show a phantom 0 and inflate the subject
      // count, which drags the student's average down, so it is excluded
      // entirely here (the cell renders as "-" instead).
      if (!hasRecord) return false;

      if (isStudentEligibleForSubject(st, sub, { level: l })) return true;

      // Legacy records that never had a subject selection keep showing any subject
      // that already has a recorded score. Once a student has an explicit subject
      // selection, a subject they are not enrolled in stays hidden even if a score
      // was recorded earlier. The score record itself is never deleted, so it
      // reappears in the broadsheet as soon as the subject is selected again.
      if (hasExplicitSelection) return false;
      return true;
    });

    const perSubject = studentSubjects.map((sub) => {
      const subjectId = sub.id;
      const subjectMaxScore = Number(sub.maxScore) === 50 ? 50 : 100;
      const scoreSubjectIds = [subjectId, ...(sub.aliasIds || [])].filter(Boolean);
      const allScores = scoreSubjectIds.map((id) => scoresByKey.get(`${st.id}_${id}`)).filter(Boolean);
      // Pick the score object that has a non-zero total, otherwise fallback to the first one
      const sc = allScores.find((s) => (Number(s.ca1 || 0) + Number(s.ca2 || 0) + Number(s.exam || 0)) > 0) || allScores[0];
      const ca1 = Number(sc?.ca1 || 0);
      const ca2 = Number(sc?.ca2 || 0);
      const ca = Number(sc?.ca || (ca1 + ca2));
      const exam = Number(sc?.exam || 0);
      const total = Math.min(ca + exam, subjectMaxScore);
      const g = gradeForTotal(total, scale);

      let automatedComment = "";
      if (isNursery && total > 0) {
        // Scale thresholds to the subject's maxScore
        const pct = (total / subjectMaxScore) * 100;
        if (pct >= 80) automatedComment = "Outstanding! Keep up the excellent work.";
        else if (pct >= 70) automatedComment = "Very good effort. Continue to do great!";
        else if (pct >= 60) automatedComment = "Good performance. Keep trying harder.";
        else if (pct >= 50) automatedComment = "Fair effort. Needs more practice and attention.";
        else if (pct >= 40) automatedComment = "Needs improvement. Encourage more engagement.";
        else automatedComment = "Requires close attention and support.";
      } else if (!isSecondary && !isNursery && total > 0) {
        if (total >= 80) automatedComment = "Outstanding performance, keep it up!";
        else if (total >= 70) automatedComment = "Excellent result, very impressive.";
        else if (total >= 60) automatedComment = "Very good performance, good job.";
        else if (total >= 50) automatedComment = "Good result, can be better.";
        else if (total >= 40) automatedComment = "Fair performance, needs improvement.";
        else automatedComment = "Poor performance, requires urgent attention.";
      }

      return {
        subjectId,
        subjectName: sub.name,
        maxScore: subjectMaxScore,
        ca1,
        ca2,
        ca,
        exam,
        total,
        grade: g.letter,
        remark: isSecondary ? g.remark : automatedComment
      };
    });
    // For average: normalise each subject score to a percentage of its maxScore, then average
    const sum = perSubject.reduce((acc, p) => acc + p.total, 0);
    const normalisedSum = perSubject.reduce((acc, p) => acc + (p.total / p.maxScore) * 100, 0);
    const average = studentSubjects.length ? Number((normalisedSum / studentSubjects.length).toFixed(2)) : 0;
    
    const scores = {};
    perSubject.forEach(ps => {
      scores[ps.subjectId] = ps;
    });

    // Students with no score recorded in any subject are left out of the
    // ranking entirely so an empty (unscored) entry can't drag positions or
    // averages down. A student counts as scored if any subject (or one of its
    // alias IDs) has a stored record for them.
    const hasScores = subjects.some((sub) => {
      const ids = [sub.id, ...(sub.aliasIds || [])].filter(Boolean);
      return ids.some((id) => scoresByKey.has(`${st.id}_${id}`));
    });

    return {
      studentId: st.id,
      firstName: st.firstName,
      lastName: st.lastName,
      scores,
      perSubject, // Keep for backward compatibility or other uses
      total: sum,
      average: average,
      hasScores
    };
  });

  // Only students with at least one recorded score take part in the ranking.
  const scoredRows = rows.filter((r) => r.hasScores);

  // Step 2: Compute Position in Subject for JSS, SSS, Primary and Nursery levels
  const hasSubjectPositions = isSecondary || l === 'Primary' || isNursery;
  if (hasSubjectPositions) {
    subjectIds.forEach(subId => {
      const subjectScores = scoredRows.map(r => {
        const ps = r.perSubject.find(ps => ps.subjectId === subId);
        return { 
          studentId: r.studentId,
          total: ps ? ps.total : 0
        };
      });
      const rankedSub = computeSubjectPositions(subjectScores);
      const posMap = new Map(rankedSub.map(rs => [rs.studentId, rs.subjectPosition]));
      
      scoredRows.forEach(r => {
        const ps = r.perSubject.find(ps => ps.subjectId === subId);
        if (ps) {
          ps.subjectPosition = posMap.get(r.studentId);
        }
      });
    });
  }

  // Step 3: Compute Overall Positions
  const ranked = computePositions(scoredRows);
  const byId = new Map(ranked.map((r) => [r.studentId, r]));
  
  return {
    subjects,
    students: students.map((s) => byId.get(s.id)).filter(Boolean)
  };
}

export function traitSheet({ students, subjects, scoresByKey, level }) {
  const rows = students.map((st) => {
    const hasExplicitSelection = Array.isArray(st.subjectIds) && st.subjectIds.length > 0;
    const studentSubjects = subjects.filter((sub) => {
      if (isStudentEligibleForSubject(st, sub, { level })) return true;

      // Same rule as the numeric broadsheet: honor an explicit subject selection
      // so unselected subjects are hidden while their stored ratings are kept.
      if (hasExplicitSelection) return false;
      const scoreSubjectIds = [sub.id, ...(sub.aliasIds || [])].filter(Boolean);
      return scoreSubjectIds.some((id) => scoresByKey.has(`${st.id}_${id}`));
    });
    const perSubject = studentSubjects.map((subject) => {
      const subjectId = subject.id;
      const scoreSubjectIds = [subjectId, ...(subject.aliasIds || [])].filter(Boolean);
      const allScores = scoreSubjectIds.map((id) => scoresByKey.get(`${st.id}_${id}`)).filter(Boolean);
      const sc = allScores.find((s) => s.rating) || allScores[0];
      const rating = sc?.rating || "";
      return {
        subjectId,
        subjectName: subject.name || subjectId,
        rating
      };
    });
    return {
      studentId: st.id,
      firstName: st.firstName,
      lastName: st.lastName,
      perSubject
    };
  });

  return { subjects, students: rows };
}

/**
 * Builds a teacher/principal performance remark from a student's computed
 * broadsheet row (which carries `average`). Used both as the report-card
 * fallback and by the form-teacher "auto-generate remarks" action so a teacher
 * never has to type a remark for every student by hand.
 */
export function generatedPerformanceRemarks(result, level) {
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

