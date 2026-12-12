import { SafeDatabase } from "../firestore-utils/index.js";

function remarkId({ session, term, studentId }) {
  return `${session}_${term}_${studentId}`;
}

export async function setTeacherRemark({ session, term, studentId, teacherRemark, setBy }) {
  return SafeDatabase.upsert("remarks", remarkId({ session, term, studentId }), {
    session,
    term,
    studentId,
    teacherRemarks: teacherRemark,
    teacherName: setBy ? String(setBy) : null
  });
}

export async function setPrincipalRemark({ session, term, studentId, principalRemark, setBy }) {
  return SafeDatabase.upsert("remarks", remarkId({ session, term, studentId }), {
    session,
    term,
    studentId,
    principalRemarks: principalRemark,
    principalName: setBy ? String(setBy) : null
  });
}

/**
 * Stores the form teacher's psychomotor ratings for a student.
 * `psychomotor` is a map of skillKey -> 1-5 rating. Reuses the remarks row
 * (and its existing `psychomotor` JSON column) so no extra table is needed.
 */
export async function setPsychomotor({ session, term, studentId, classId, psychomotor }) {
  const payload = {
    session,
    term,
    studentId,
    psychomotor: psychomotor && typeof psychomotor === "object" ? psychomotor : {}
  };
  if (classId) payload.classId = classId;
  return SafeDatabase.upsert("remarks", remarkId({ session, term, studentId }), payload);
}

export async function listRemarksForStudents({ session, term, studentIds }) {
  if (!session || !term || !Array.isArray(studentIds) || studentIds.length === 0) return [];
  const { data } = await SafeDatabase.query(
    "remarks",
    [
      ["session", "==", session],
      ["term", "==", term],
      ["studentId", "in", studentIds]
    ],
    { pageSize: 1000 }
  );
  return data.map((entry) => ({
    ...entry,
    teacherRemark: entry.teacherRemarks || entry.teacherRemark || "",
    principalRemark: entry.principalRemarks || entry.principalRemark || "",
    psychomotor: entry.psychomotor && typeof entry.psychomotor === "object" ? entry.psychomotor : {}
  }));
}

export async function getRemarks({ session, term, studentId }) {
  try {
    const data = await SafeDatabase.getById("remarks", remarkId({ session, term, studentId }));
    return {
      ...data,
      teacherRemark: data.teacherRemarks || data.teacherRemark || "",
      principalRemark: data.principalRemarks || data.principalRemark || "",
      psychomotor: data.psychomotor && typeof data.psychomotor === "object" ? data.psychomotor : {}
    };
  } catch (error) {
    if (error.statusCode === 404) return null;
    throw error;
  }
}

