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
