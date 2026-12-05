import { isStudentEligibleForSubject } from "./subjectEligibility.js";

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
      if (isStudentEligibleForSubject(st, sub, { level: l })) return true;

      // Legacy records that never had a subject selection keep showing any subject
      // that already has a recorded score. Once a student has an explicit subject
      // selection, a subject they are not enrolled in stays hidden even if a score
      // was recorded earlier. The score record itself is never deleted, so it
      // reappears in the broadsheet as soon as the subject is selected again.
      if (hasExplicitSelection) return false;
      const scoreSubjectIds = [sub.id, ...(sub.aliasIds || [])].filter(Boolean);
      return scoreSubjectIds.some((id) => scoresByKey.has(`${st.id}_${id}`));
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

    return {
      studentId: st.id,
      firstName: st.firstName,
      lastName: st.lastName,
      scores,
      perSubject, // Keep for backward compatibility or other uses
      total: sum,
      average: average
    };
  });

  // Step 2: Compute Position in Subject for JSS, SSS, Primary and Nursery levels
  const hasSubjectPositions = isSecondary || l === 'Primary' || isNursery;
  if (hasSubjectPositions) {
    subjectIds.forEach(subId => {
      const subjectScores = rows.map(r => {
        const ps = r.perSubject.find(ps => ps.subjectId === subId);
        return { 
          studentId: r.studentId,
          total: ps ? ps.total : 0
        };
      });
      const rankedSub = computeSubjectPositions(subjectScores);
      const posMap = new Map(rankedSub.map(rs => [rs.studentId, rs.subjectPosition]));
      
      rows.forEach(r => {
        const ps = r.perSubject.find(ps => ps.subjectId === subId);
        if (ps) {
          ps.subjectPosition = posMap.get(r.studentId);
        }
      });
    });
  }

  // Step 3: Compute Overall Positions
  const ranked = computePositions(rows);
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

