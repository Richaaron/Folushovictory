import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalizeSubjectPayload,
  isReligiousStudiesAlias,
  isReligiousStudiesName,
  mergeCanonicalSubjects
} from "../src/subjectAliases.js";
import { isStudentEligibleForSubject } from "../src/subjectEligibility.js";
import { subjectIsReligious } from "../src/subjectRoster.js";

test("recognises the four long-form religious studies names", () => {
  for (const name of [
    "Religious studies CRS JSS",
    "Religious studies IRS JSS",
    "Religious studies CRS SSS",
    "Religious studies IRS SSS"
  ]) {
    assert.equal(isReligiousStudiesAlias(name), true, `${name} should be a religious alias`);
    assert.equal(isReligiousStudiesName(name), true, `${name} should be religious`);
  }
});

test("keeps short CRS/IRS forms and the plain canonical name working", () => {
  assert.equal(isReligiousStudiesAlias("CRS"), true);
  assert.equal(isReligiousStudiesAlias("IRS SSS"), true);
  assert.equal(isReligiousStudiesName("Religious Studies"), true);
  assert.equal(isReligiousStudiesAlias("Religious Studies"), false);
  assert.equal(isReligiousStudiesName("Mathematics"), false);
});

test("stores each religious subject under its own distinct name", () => {
  const payload = canonicalizeSubjectPayload({ name: "Religious studies CRS JSS", level: "JSS" });
  assert.equal(payload.name, "Religious studies CRS JSS");
  const sss = canonicalizeSubjectPayload({ name: "Religious studies IRS SSS", level: "SSS", track: null });
  assert.equal(sss.name, "Religious studies IRS SSS");
  assert.equal(sss.track, "General");
});

test("merges CRS/IRS into one broadsheet column per level, keeping other subjects apart", () => {
  const merged = mergeCanonicalSubjects([
    { id: "crs-jss", name: "Religious studies CRS JSS", level: "JSS", track: null, maxScore: 100 },
    { id: "irs-jss", name: "Religious studies IRS JSS", level: "JSS", track: null, maxScore: 100 },
    { id: "crs-sss", name: "Religious studies CRS SSS", level: "SSS", track: null, maxScore: 100 },
    { id: "irs-sss", name: "Religious studies IRS SSS", level: "SSS", track: null, maxScore: 100 },
    { id: "math-jss", name: "Mathematics", level: "JSS", track: null, maxScore: 100 }
  ]);

  assert.equal(merged.length, 3);

  const jssReligious = merged.find((s) => s.name === "Religious Studies" && s.level === "JSS");
  assert.ok(jssReligious, "JSS religious column missing");
  assert.deepEqual(new Set([jssReligious.id, ...jssReligious.aliasIds]), new Set(["crs-jss", "irs-jss"]));

  const sssReligious = merged.find((s) => s.name === "Religious Studies" && s.level === "SSS");
  assert.ok(sssReligious, "SSS religious column missing");
  assert.deepEqual(new Set([sssReligious.id, ...sssReligious.aliasIds]), new Set(["crs-sss", "irs-sss"]));

  assert.ok(merged.some((s) => s.name === "Mathematics"), "non-religious subject was dropped");
});

test("treats long-form religious subjects as lower-school electives", () => {
  const cls = { id: "jss-1", level: "JSS" };
  const crs = { id: "crs-jss", name: "Religious studies CRS JSS", level: "JSS" };

  assert.equal(isStudentEligibleForSubject({ subjectIds: ["crs-jss"] }, crs, cls), true);
  assert.equal(isStudentEligibleForSubject({ subjectIds: ["irs-jss"] }, crs, cls), false);
  assert.equal(isStudentEligibleForSubject({ subjectIds: [] }, crs, cls), true);
});

test("flags long-form religious subjects for roster filtering", () => {
  assert.equal(subjectIsReligious({ name: "Religious studies IRS JSS" }), true);
  assert.equal(subjectIsReligious({ name: "Mathematics" }), false);
});
