import dotenv from "dotenv";
dotenv.config();

import { assertConfig } from "../src/config.js";
import { SafeDatabase } from "../src/firestore-utils/index.js";
import { getIdColumnName } from "../src/firestore-utils/db-utils.js";

assertConfig();

const TARGET_SESSION = "2026/2027";
const TARGET_TERM = "1st";
const COLLECTIONS_TO_BACKUP = [
  "subjects",
  "classes",
  "students",
  "scores",
  "assignments",
  "registrationCodes",
  "publishes",
  "releases",
  "remarks"
];

async function queryAll(collectionName) {
  const idCol = getIdColumnName(collectionName);
  const rows = [];
  let lastId = null;
  let hasMore = true;

  while (hasMore) {
    const constraints = [];
    if (lastId !== null) constraints.push([idCol, ">", lastId]);
    const result = await SafeDatabase.query(collectionName, constraints, { pageSize: 1000 });
    rows.push(...result.data);
    hasMore = result.hasMore;
    lastId = result.lastDoc?.[idCol] ?? null;
    if (!hasMore || result.data.length === 0) break;
  }

  return rows;
}

function canonicalName(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toUpperCase();
}

function subjectLevel(subject) {
  const level = canonicalName(subject.level);
  if (level.startsWith("JSS") || level.includes("JUNIOR")) return "JSS";
  if (level.startsWith("SSS") || level.includes("SENIOR")) return "SSS";
  return level;
}

function religiousVariant(subject) {
  const name = canonicalName(subject.name || subject.originalName);
  if (/^IRS(?:\s+(JSS|SSS))?$/.test(name)) return "IRS";
  if (/^CRS(?:\s+(JSS|SSS))?$/.test(name)) return "CRS";
  if (name.includes("ISLAMIC")) return "IRS";
  if (name.includes("CHRISTIAN")) return "CRS";
  return null;
}

async function main() {
  const backup = {};
  for (const collectionName of COLLECTIONS_TO_BACKUP) {
    try {
      backup[collectionName] = await queryAll(collectionName);
      console.log(`Backed up ${backup[collectionName].length} ${collectionName} record(s).`);
    } catch (error) {
      console.error(`Backup failed for ${collectionName}:`, error?.message || error);
      throw error;
    }
  }

  console.log("\nWriting the full backup before any repair...");
  await SafeDatabase.upsert("backups", `religious-studies-${TARGET_SESSION.replace(/\//g, "-")}-${TARGET_TERM}-${Date.now()}`, {
    id: `religious-studies-${TARGET_SESSION}-${TARGET_TERM}`,
    session: TARGET_SESSION,
    term: TARGET_TERM,
    createdAt: new Date().toISOString(),
    collections: COLLECTIONS_TO_BACKUP,
    data: backup
  });

  const subjects = backup.subjects;
  const relevantSubjects = subjects.filter((subject) => {
    const level = subjectLevel(subject);
    return (level === "JSS" || level === "SSS") && religiousVariant(subject);
  });

  if (relevantSubjects.length === 0) {
    console.log("No JSS/SSS CRS or IRS subject records were found. Nothing was changed.");
    return;
  }

  const subjectsByLevelAndVariant = new Map();
  for (const subject of relevantSubjects) {
    const key = `${subjectLevel(subject)}|${religiousVariant(subject)}`;
    if (!subjectsByLevelAndVariant.has(key)) subjectsByLevelAndVariant.set(key, []);
    subjectsByLevelAndVariant.get(key).push(subject);
  }

  console.log("\nDetected Religious Studies subject groups:");
  for (const [key, group] of subjectsByLevelAndVariant.entries()) {
    console.log(`  ${key}: ${group.length} record(s) - ${group.map((s) => `${canonicalName(s.name)} [${s.id}]`).join(", ")}`);
  }

  const affectedScores = backup.scores.filter((score) =>
    String(score.session || "") === TARGET_SESSION &&
    String(score.term || "") === TARGET_TERM
  );

  console.log(`\nDetected ${affectedScores.length} 2026/2027 1st-term score record(s).`);
  console.log("The backup script intentionally performs no destructive repair or student reassignment.");
  console.log("Student CRS/IRS reassignment will be handled separately after identifying the live subject IDs.");
}

main().catch((error) => {
  console.error("Failed to create backup or inspect records:", error);
  process.exit(1);
});
