import { listStudentsForSessionClass } from "../repos/students.js";
import { listScoresForClass } from "../repos/scores.js";
import { getGradingScale } from "../repos/config.js";
import { listSubjects, getSubjectById } from "../repos/subjects.js";
import { numericBroadsheet } from "../compute.js";
import { isSubjectAvailableForClass } from "../subjectEligibility.js";
import { isReligiousStudiesAlias, mergeCanonicalSubjects, normalizeLevel, RELIGIOUS_STUDIES_NAME } from "../subjectAliases.js";

/**
 * Resolves the list of subjects that apply to a class, honouring the class's
 * explicit subject selection (with the Religious Studies alias merge) and
 * falling back to level-based subject matching.
 * Shared by the results/report builder and the form-teacher remark generator.
 */
export async function subjectsForClass(cls) {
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

/**
 * Computes the broadsheet rows (total, average, position, per-subject scores)
 * for every student in a class for a given session and term.
 * Returns the ranked student rows produced by `numericBroadsheet`.
 */
export async function buildClassPerformanceRows({ cls, session, term }) {
  const [students, subjects, scores, scale] = await Promise.all([
    listStudentsForSessionClass(cls.id, session, term),
    subjectsForClass(cls).catch((error) => {
      console.error("Performance subjects load failed:", error?.message || error);
      return [];
    }),
    listScoresForClass({ session: String(session), term: String(term), classId: String(cls.id) }).catch((error) => {
      console.error("Performance scores load failed:", error?.message || error);
      return [];
    }),
    getGradingScale().catch((error) => {
      console.error("Performance grading scale load failed:", error?.message || error);
      return null;
    })
  ]);

  const scoresByKey = new Map(scores.map((s) => [`${s.studentId}_${s.subjectId}`, s]));
  const sheet = numericBroadsheet({ students, subjects, scoresByKey, scale, level: cls.level });
  return sheet.students;
}
