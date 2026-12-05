import { SafeDatabase } from "../firestore-utils/index.js";

function normalizeTerm(value) {
  const t = String(value || '').trim().toLowerCase();
  if (t === 'first' || t === 'first term' || t === '1') return '1st';
  if (t === 'second' || t === 'second term' || t === '2') return '2nd';
  if (t === 'third' || t === 'third term' || t === '3') return '3rd';
  if (['1st', '2nd', '3rd'].includes(t)) return t;
  return String(value || '').trim();
}

function termVariants(value) {
  const normalized = normalizeTerm(value);
  const raw = String(value || '').trim();
  const variants = new Set();
  if (normalized) variants.add(normalized);
  if (raw && raw !== normalized) variants.add(raw);
  const ordinalToWord = { '1st': 'First', '2nd': 'Second', '3rd': 'Third' };
  if (ordinalToWord[normalized]) variants.add(ordinalToWord[normalized]);
  return [...variants];
}

function scoreId({ session, term, classId, studentId, subjectId }) {
  return `${session}_${term}_${classId}_${studentId}_${subjectId}`;
}

export async function upsertNumericScore({ session, term, classId, studentId, subjectId, ca1, ca2, exam, enteredBy }) {
  term = normalizeTerm(term);
  const customDocId = scoreId({ session, term, classId, studentId, subjectId });

  // Defensive merge: never overwrite a previously entered non-zero value with 0.
  // If the score entry form prefill fails for any reason, a blank field would
  // otherwise arrive as 0 and destroy an existing score.
  const incomingCa1 = Number(ca1 || 0);
  const incomingCa2 = Number(ca2 || 0);
  const incomingExam = Number(exam || 0);

  let existing = null;
  try {
    existing = await SafeDatabase.getById("scores", customDocId);
  } catch (err) {
    if (err?.statusCode !== 404) throw err;
  }

  const finalCa1 = existing && incomingCa1 === 0 && Number(existing.ca1 || 0) > 0 ? Number(existing.ca1) : incomingCa1;
  const finalCa2 = existing && incomingCa2 === 0 && Number(existing.ca2 || 0) > 0 ? Number(existing.ca2) : incomingCa2;
  const finalExam = existing && incomingExam === 0 && Number(existing.exam || 0) > 0 ? Number(existing.exam) : incomingExam;

  return SafeDatabase.upsert("scores", customDocId, {
    session,
    term,
    classId,
    studentId,
    subjectId,
    type: "NUMERIC",
    ca1: finalCa1,
    ca2: finalCa2,
    ca: finalCa1 + finalCa2,
    exam: finalExam,
    enteredBy
  });
}

export async function upsertTraitScore({ session, term, classId, studentId, subjectId, rating, enteredBy }) {
  term = normalizeTerm(term);
  const customDocId = scoreId({ session, term, classId, studentId, subjectId });
  return SafeDatabase.upsert("scores", customDocId, {
    session,
    term,
    classId,
    studentId,
    subjectId,
    type: "TRAIT",
    rating,
    enteredBy
  });
}

function dedupeScores(data) {
  const seen = new Map();
  for (const s of data) {
    const key = `${s.studentId}_${s.subjectId}`;
    const existing = seen.get(key);
    if (!existing || s.updatedAt > existing.updatedAt) {
      seen.set(key, s);
    }
  }
  return [...seen.values()];
}

export async function listScoresForClass({ session, term, classId }) {
  const terms = termVariants(term);
  const { data } = await SafeDatabase.query(
    "scores",
    [
      ["session", "==", String(session)],
      ["term", "in", terms],
      ["classId", "==", String(classId)]
    ],
    { pageSize: 1000, orderBy: "updatedAt", orderDirection: "desc" }
  );
  return dedupeScores(data);
}

export async function listScoresForStudent({ session, term, studentId }) {
  const terms = termVariants(term);
  const { data } = await SafeDatabase.query(
    "scores",
    [
      ["session", "==", String(session)],
      ["term", "in", terms],
      ["studentId", "==", String(studentId)]
    ],
    { pageSize: 1000, orderBy: "updatedAt", orderDirection: "desc" }
  );
  return dedupeScores(data);
}

export async function listScoresForStudentSession({ session, studentId }) {
  const { data } = await SafeDatabase.query(
    "scores",
    [
      ["session", "==", String(session)],
      ["studentId", "==", String(studentId)]
    ],
    { pageSize: 1000, orderBy: "updatedAt", orderDirection: "desc" }
  );
  return dedupeScores(data);
}
