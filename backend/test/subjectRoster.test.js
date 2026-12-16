import test from "node:test";
import assert from "node:assert/strict";
import { studentOffersSubject } from "../src/subjectRoster.js";

const scienceClass = { id: "sss-1", level: "SSS", track: "Science" };

test("includes a student explicitly enrolled in a subject", () => {
  assert.equal(
    studentOffersSubject(
      { subjectIds: ["physics-id"] },
      scienceClass,
      { id: "physics-id", name: "Physics", track: "Science" },
      ["physics-id"]
    ),
    true
  );
});

test("includes compulsory SSS core subjects for legacy records", () => {
  assert.equal(
    studentOffersSubject(
      { subjectIds: [] },
      scienceClass,
      { id: "math-id", name: "Mathematics" },
      ["math-id"]
    ),
    true
  );
});

test("uses the student's stream, not the class stream, for track subjects", () => {
  const physics = { id: "physics-id", name: "Physics", track: "Science" };
  assert.equal(studentOffersSubject({ subjectIds: [], stream: "Science" }, scienceClass, physics), true);
  assert.equal(studentOffersSubject({ subjectIds: [], stream: "Art" }, scienceClass, physics), false);
  assert.equal(studentOffersSubject({ subjectIds: [] }, scienceClass, physics), false);
});

test("does not assign unselected SSS electives to everyone", () => {
  assert.equal(
    studentOffersSubject({ subjectIds: [] }, scienceClass, { id: "elective-id", name: "Accounting" }),
    false
  );
});

test("requires explicit enrollment for lower-school Religious Studies aliases", () => {
  const cls = { id: "jss-1", level: "JSS" };
  const irs = { id: "irs-id", name: "IRS JSS" };
  const aliasIds = ["irs-id", "religious-id"];
  assert.equal(studentOffersSubject({ subjectIds: [] }, cls, irs, aliasIds), false);
  assert.equal(studentOffersSubject({ subjectIds: ["religious-id"] }, cls, irs, aliasIds), true);
});

test("offers general lower-school subjects to every student in the class", () => {
  const cls = { id: "jss-1", level: "JSS" };
  const english = { id: "english-id", name: "English Language" };
  assert.equal(studentOffersSubject({ subjectIds: [] }, cls, english), true);
  assert.equal(studentOffersSubject({ subjectIds: ["math-id"] }, cls, english), true);
});

test("excludes every subject when the no-subjects sentinel is set", () => {
  const cls = { id: "sss-1", level: "SSS", track: "Science" };
  const math = { id: "math-id", name: "Mathematics" };
  assert.equal(studentOffersSubject({ subjectIds: ["__none__"], stream: "Science" }, cls, math), false);
});

test("only offers the assigned subjects once an SSS student has a selection", () => {
  const physics = { id: "physics-id", name: "Physics", track: "Science" };
  const math = { id: "math-id", name: "Mathematics" };
  const student = { subjectIds: ["gov-id"], stream: "Science" };
  // The assigned (Art) subject is offered despite the Science stream...
  assert.equal(
    studentOffersSubject(student, scienceClass, { id: "gov-id", name: "Government", track: "Art" }),
    true
  );
  // ...while unselected arm/core subjects are not auto-added.
  assert.equal(studentOffersSubject(student, scienceClass, physics), false);
  assert.equal(studentOffersSubject(student, scienceClass, math), false);
});
