export const RELIGIOUS_STUDIES_NAME = "Religious Studies";

// Sentinel stored in a student's subjectIds when an admin explicitly clears
// every subject. Without it, an empty array is indistinguishable from a legacy
// record that never had a selection — which the backend treats as "all subjects".
export const NO_SUBJECTS_SENTINEL = "__none__";

export function normalizeLevel(level) {
  const normalized = String(level || "").trim().toUpperCase();
  if (["NUR", "PRE NURSERY", "NURSERY 1", "NURSERY 2"].includes(normalized) || normalized.startsWith("PRE") || normalized.startsWith("NUR") || normalized.includes("NURSERY")) return "Nursery";
  if (["PRY", "PRIMARY"].includes(normalized) || normalized.startsWith("PRY") || normalized.startsWith("PRIMARY")) return "Primary";
  if (normalized.startsWith("JSS") || normalized.includes("JUNIOR SECONDARY") || normalized.startsWith("JR")) return "JSS";
  if (normalized.startsWith("SSS") || normalized.includes("SENIOR SECONDARY") || normalized.startsWith("SR")) return "SSS";
  return normalized;
}

function cleanSubjectName(name) {
  return String(name || "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

const RELIGIOUS_SHORT_PATTERN = /^(CRS|CRK|IRS|IRK)(\s+(JSS|SSS))?$/;
const RELIGIOUS_LONG_PATTERN = /^RELIGIOUS(\s+STUDIES)?\s+(CRS|CRK|IRS|IRK)(\s+(JSS|SSS))?$/;

export function isReligiousStudiesAlias(name) {
  const cleaned = cleanSubjectName(name);
  if (!cleaned || cleaned === "RELIGIOUS STUDIES") return false;
  return RELIGIOUS_SHORT_PATTERN.test(cleaned) || RELIGIOUS_LONG_PATTERN.test(cleaned);
}

// True for any religious-studies subject: the canonical name plus every CRS/IRS
// variant (e.g. "CRS", "IRS SSS", "Religious Studies CRS JSS").
export function isReligiousStudiesName(name) {
  const cleaned = cleanSubjectName(name);
  return cleaned === "RELIGIOUS STUDIES" || isReligiousStudiesAlias(cleaned);
}

// Subjects keep their own distinct name so CRS and IRS stay separate records.
// They only collapse into one broadsheet column via mergeCanonicalSubjects().
export function canonicalSubjectName(name) {
  return String(name || "").trim();
}

export function canonicalizeSubject(subject) {
  if (!subject) return subject;
  const originalName = String(subject.name || "").trim();
  return {
    ...subject,
    originalName,
    name: canonicalSubjectName(originalName)
  };
}

export function canonicalizeSubjectPayload(data) {
  const name = canonicalSubjectName(data?.name);
  const maxScore = Number(data?.maxScore) === 50 ? 50 : 100;
  return {
    ...data,
    name,
    maxScore,
    assessmentType: "NUMERIC", // All subjects are now numeric
    track: isReligiousStudiesName(name) && normalizeLevel(data?.level) === "SSS"
      ? (data?.track || "General")
      : data?.track
  };
}

export function mergeCanonicalSubjects(subjects) {
  const grouped = new Map();

  for (const subject of subjects || []) {
    if (!subject) continue;
    const normalized = canonicalizeSubject(subject);
    const level = normalizeLevel(normalized.level);
    const religious = isReligiousStudiesName(normalized.originalName || normalized.name);
    // Religious studies variants (CRS/IRS, per level) share one broadsheet column.
    const key = religious
      ? [level, level === "SSS" ? (normalized.track || "General") : "", RELIGIOUS_STUDIES_NAME].join("|")
      : [level, normalized.track || "", cleanSubjectName(normalized.name)].join("|");

    const existing = grouped.get(key);
    const aliasIds = [
      ...new Set([
        ...(existing?.aliasIds || []),
        existing?.id,
        normalized.id,
        ...(normalized.aliasIds || [])
      ].filter(Boolean))
    ];

    const preferred =
      existing && !isReligiousStudiesAlias(existing.originalName || existing.name)
        ? existing
        : normalized;

    grouped.set(key, {
      ...preferred,
      name: religious ? RELIGIOUS_STUDIES_NAME : normalized.name,
      originalName: preferred.originalName || preferred.name,
      aliasIds
    });
  }

  return Array.from(grouped.values()).map((subject) => ({
    ...subject,
    aliasIds: subject.aliasIds?.filter((id) => id !== subject.id) || []
  }));
}
