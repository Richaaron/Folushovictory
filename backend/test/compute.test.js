import test from "node:test";
import assert from "node:assert/strict";
import { numericBroadsheet, traitSheet } from "../src/compute.js";

const level = "SSS";
const subjects = [
  { id: "math-id", name: "Mathematics", maxScore: 100 },
  { id: "geo-id", name: "Geography", maxScore: 100 }
];
const scale = { grades: [{ min: 0, max: 100, letter: "A", remark: "Excellent" }] };

function scoresByKeyFor(studentId, subjectId, values = {}) {
  const ca1 = values.ca1 ?? 10;
  const ca2 = values.ca2 ?? 10;
  const exam = values.exam ?? 40;
  return new Map([[`${studentId}_${subjectId}`, { ca1, ca2, ca: ca1 + ca2, exam }]]);
}

test("hides a retained score when an explicit selection excludes the subject", () => {
  const students = [{ id: "s1", firstName: "A", lastName: "B", subjectIds: ["math-id"] }];
  const scoresByKey = scoresByKeyFor("s1", "geo-id");
  const sheet = numericBroadsheet({ students, subjects, scoresByKey, scale, level });
  const row = sheet.students[0];
  assert.equal(row.perSubject.some((p) => p.subjectId === "geo-id"), false);
});

test("no-subjects sentinel hides every subject, including core and scored ones", () => {
  const students = [{ id: "s1", firstName: "A", lastName: "B", subjectIds: ["__none__"] }];
  const scoresByKey = new Map([
    ...scoresByKeyFor("s1", "math-id", { ca1: 10, ca2: 10, exam: 50 }),
    ...scoresByKeyFor("s1", "geo-id")
  ]);
  const sheet = numericBroadsheet({ students, subjects, scoresByKey, scale, level });
  assert.equal(sheet.students[0].perSubject.length, 0);
});

test("restores the retained score once the subject is re-selected", () => {
  const students = [{ id: "s1", firstName: "A", lastName: "B", subjectIds: ["math-id", "geo-id"] }];
  const scoresByKey = scoresByKeyFor("s1", "geo-id", { ca1: 5, ca2: 5, exam: 30 });
  const sheet = numericBroadsheet({ students, subjects, scoresByKey, scale, level });
  const geo = sheet.students[0].perSubject.find((p) => p.subjectId === "geo-id");
  assert.ok(geo);
  assert.equal(geo.total, 40);
});

test("keeps showing recorded scores for legacy records without a selection", () => {
  const students = [{ id: "s1", firstName: "A", lastName: "B", subjectIds: [] }];
  const scoresByKey = scoresByKeyFor("s1", "geo-id");
  const sheet = numericBroadsheet({ students, subjects, scoresByKey, scale, level });
  assert.equal(sheet.students[0].perSubject.some((p) => p.subjectId === "geo-id"), true);
});

test("hides an all-zero phantom record for a legacy student's unoffered subject", () => {
  const students = [{ id: "s1", firstName: "A", lastName: "B", subjectIds: [], stream: "Art" }];
  // Geography is an SSS elective this student never registered for; a leftover
  // all-zero record must not surface as 0 in the broadsheet.
  const scoresByKey = scoresByKeyFor("s1", "geo-id", { ca1: 0, ca2: 0, exam: 0 });
  const sheet = numericBroadsheet({ students, subjects, scoresByKey, scale, level });
  assert.equal(sheet.students[0].perSubject.some((p) => p.subjectId === "geo-id"), false);
});

test("leaves out a student who has no score recorded in any subject", () => {
  const students = [
    { id: "s1", firstName: "A", lastName: "B", subjectIds: ["math-id"] },
    { id: "s2", firstName: "C", lastName: "D", subjectIds: ["math-id"] }
  ];
  const scoresByKey = scoresByKeyFor("s1", "math-id");
  const sheet = numericBroadsheet({ students, subjects, scoresByKey, scale, level });
  assert.equal(sheet.students.length, 1);
  assert.equal(sheet.students[0].studentId, "s1");
});

test("ranks only the students who have scores", () => {
  const students = [
    { id: "s1", firstName: "A", lastName: "B", subjectIds: ["math-id"] },
    { id: "s2", firstName: "C", lastName: "D", subjectIds: ["math-id"] },
    { id: "s3", firstName: "E", lastName: "F", subjectIds: ["math-id"] }
  ];
  const scoresByKey = new Map([
    ...scoresByKeyFor("s1", "math-id", { ca1: 20, ca2: 20, exam: 50 }),
    ...scoresByKeyFor("s2", "math-id", { ca1: 5, ca2: 5, exam: 20 })
  ]);
  const sheet = numericBroadsheet({ students, subjects, scoresByKey, scale, level });
  assert.equal(sheet.students.length, 2);
  const s1 = sheet.students.find((r) => r.studentId === "s1");
  const s2 = sheet.students.find((r) => r.studentId === "s2");
  assert.ok(s1 && s2);
  assert.equal(s1.position, 1);
  assert.equal(s2.position, 2);
});

test("keeps a student with a score in only one subject in the ranking", () => {
  const students = [
    { id: "s1", firstName: "A", lastName: "B", subjectIds: ["math-id", "geo-id"] },
    { id: "s2", firstName: "C", lastName: "D", subjectIds: ["math-id"] }
  ];
  const scoresByKey = new Map([
    ...scoresByKeyFor("s1", "math-id", { ca1: 10, ca2: 10, exam: 40 }),
    ...scoresByKeyFor("s2", "geo-id", { ca1: 8, ca2: 8, exam: 30 })
  ]);
  const sheet = numericBroadsheet({ students, subjects, scoresByKey, scale, level });
  assert.equal(sheet.students.length, 2);
});

test("leaves an offered-but-unscored subject out so no phantom 0 drags the average", () => {
  const students = [{ id: "s1", firstName: "A", lastName: "B", subjectIds: ["math-id", "geo-id"] }];
  const scoresByKey = scoresByKeyFor("s1", "math-id", { ca1: 10, ca2: 10, exam: 40 });
  const sheet = numericBroadsheet({ students, subjects, scoresByKey, scale, level });
  const row = sheet.students[0];
  assert.equal(row.perSubject.some((p) => p.subjectId === "geo-id"), false);
  assert.equal(row.average, 60);
});

const traitSubjects = [
  { id: "crs-id", name: "CRS", maxScore: 100 },
  { id: "english-id", name: "English Language", maxScore: 100 }
];

test("trait sheet hides an unselected religious subject but keeps its rating", () => {
  const students = [{ id: "s1", firstName: "A", lastName: "B", subjectIds: ["english-id"] }];
  const scoresByKey = new Map([["s1_crs-id", { rating: "Excellent" }]]);
  const sheet = traitSheet({ students, subjects: traitSubjects, scoresByKey, level: "Nursery" });
  assert.equal(sheet.students[0].perSubject.some((p) => p.subjectId === "crs-id"), false);
});

test("trait sheet restores the rating once the subject is re-selected", () => {
  const students = [{ id: "s1", firstName: "A", lastName: "B", subjectIds: ["english-id", "crs-id"] }];
  const scoresByKey = new Map([["s1_crs-id", { rating: "Excellent" }]]);
  const sheet = traitSheet({ students, subjects: traitSubjects, scoresByKey, level: "Nursery" });
  const crs = sheet.students[0].perSubject.find((p) => p.subjectId === "crs-id");
  assert.ok(crs);
  assert.equal(crs.rating, "Excellent");
});

test("trait sheet keeps showing rated subjects for legacy records without a selection", () => {
  const students = [{ id: "s1", firstName: "A", lastName: "B", subjectIds: [] }];
  const scoresByKey = new Map([["s1_crs-id", { rating: "Excellent" }]]);
  const sheet = traitSheet({ students, subjects: traitSubjects, scoresByKey, level: "Nursery" });
  assert.equal(sheet.students[0].perSubject.some((p) => p.subjectId === "crs-id"), true);
});
