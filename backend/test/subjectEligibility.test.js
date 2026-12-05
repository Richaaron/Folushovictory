import test from "node:test";
import assert from "node:assert/strict";
import { getSubjectCategory, isStudentEligibleForSubject } from "../src/subjectEligibility.js";

const sssClass = { id: "sss-1", level: "SSS" };
const agric = { id: "agric-id", name: "Agricultural Science", level: "SSS", track: "Science" };

test("classifies Agricultural Science as a Science Arm subject", () => {
  assert.equal(getSubjectCategory(agric, "SSS"), "Science Arm");
});

test("classifies Agricultural Science by name when no track is set", () => {
  const noTrack = { id: "agric-id", name: "Agricultural Science", level: "SSS" };
  assert.equal(getSubjectCategory(noTrack, "SSS"), "Science Arm");
});

test("only offers Agricultural Science to Science stream students", () => {
  assert.equal(
    isStudentEligibleForSubject({ subjectIds: [], stream: "Science" }, agric, sssClass),
    true
  );
  assert.equal(
    isStudentEligibleForSubject({ subjectIds: [], stream: "Art" }, agric, sssClass),
    false
  );
});

test("offers Agricultural Science to any student explicitly registered for it", () => {
  assert.equal(
    isStudentEligibleForSubject({ subjectIds: ["agric-id"], stream: "Commercial" }, agric, sssClass),
    true
  );
});

test("offers nothing when the no-subjects sentinel is present", () => {
  const math = { id: "math-id", name: "Mathematics", level: "SSS" };
  assert.equal(
    isStudentEligibleForSubject({ subjectIds: ["__none__"], stream: "Science" }, math, sssClass),
    false
  );
  assert.equal(
    isStudentEligibleForSubject({ subjectIds: ["__none__"], stream: "Science" }, agric, sssClass),
    false
  );
});

test("ignores the no-subjects sentinel once a real subject is chosen", () => {
  assert.equal(
    isStudentEligibleForSubject({ subjectIds: ["__none__", "agric-id"], stream: "Art" }, agric, sssClass),
    true
  );
});
