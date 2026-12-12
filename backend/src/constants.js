export const Roles = Object.freeze({
  ADMIN: "ADMIN",
  TEACHER: "TEACHER",
  PARENT: "PARENT",
  STUDENT: "STUDENT"
});

export const Portals = Object.freeze({
  ADMIN: "ADMIN",
  TEACHER: "TEACHER",
  PARENT: "PARENT",
  STUDENT: "STUDENT"
});

export const AssessmentTypes = Object.freeze({
  NUMERIC: "NUMERIC",
  TRAIT: "TRAIT"
});

export const PublishStatus = Object.freeze({
  DRAFT: "DRAFT",
  PUBLISHED: "PUBLISHED"
});

export const TraitRatings = Object.freeze({
  EXCELLENT: "Excellent",
  GOOD: "Good",
  FAIR: "Fair",
  POOR: "Poor"
});

// Psychomotor domain: physical/practical skills rated by the form teacher.
// Each skill is scored 1-5 (see PsychomotorRatingLabels).
export const PsychomotorSkills = Object.freeze([
  { key: "handwriting", label: "Handwriting" },
  { key: "drawing", label: "Drawing & Painting" },
  { key: "sports", label: "Sports & Games" },
  { key: "tools", label: "Handling of Tools" },
  { key: "music", label: "Musical Skills" },
  { key: "speech", label: "Speech & Communication" }
]);

export const PsychomotorRatingLabels = Object.freeze({
  5: "Excellent",
  4: "Very Good",
  3: "Good",
  2: "Fair",
  1: "Poor"
});
