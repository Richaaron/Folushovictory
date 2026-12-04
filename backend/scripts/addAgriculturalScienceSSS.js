import dotenv from "dotenv";
dotenv.config();

import { assertConfig } from "../src/config.js";
import { SafeDatabase } from "../src/firestore-utils/index.js";
import { createSubject } from "../src/repos/subjects.js";
import { normalizeLevel } from "../src/subjectAliases.js";

assertConfig();

const SUBJECT_NAME = "Agricultural Science";
const LEVEL = "SSS";
const TRACK = "Science";

function matchesName(subject, name) {
  const target = name.trim().toUpperCase();
  return [subject?.name, subject?.originalName]
    .map((value) => String(value || "").trim().toUpperCase())
    .some((value) => value === target);
}

async function main() {
  const { data: subjects } = await SafeDatabase.query("subjects", [], { pageSize: 1000 });

  const existing = subjects.find(
    (subject) => normalizeLevel(subject.level) === LEVEL && matchesName(subject, SUBJECT_NAME)
  );

  if (existing) {
    console.log(`"${SUBJECT_NAME}" already exists for ${LEVEL} (id: ${existing.id}). Nothing to do.`);
    return;
  }

  const created = await createSubject({
    name: SUBJECT_NAME,
    level: LEVEL,
    track: TRACK,
    maxScore: 100
  });

  console.log(`Added "${SUBJECT_NAME}" for ${LEVEL} (${TRACK} arm) (id: ${created.id}).`);
}

main().catch((error) => {
  console.error("Failed to add Agricultural Science for SSS:", error);
  process.exit(1);
});
