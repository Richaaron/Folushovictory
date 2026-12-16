import { assertConfig } from "../src/config.js";
import { getGradingScale, setGradingScale } from "../src/repos/config.js";

assertConfig();

// A/B/C/P/F scale: 70+/60+/50+/40+/<40.
const NEW_SCALE = {
  grades: [
    { letter: "A", min: 70, max: 100, remark: "Excellent" },
    { letter: "B", min: 60, max: 69, remark: "Very Good" },
    { letter: "C", min: 50, max: 59, remark: "Good" },
    { letter: "P", min: 40, max: 49, remark: "Pass" },
    { letter: "F", min: 0, max: 39, remark: "Needs Improvement" }
  ]
};

async function run() {
  const before = await getGradingScale().catch(() => null);
  console.log("Current grading scale:", JSON.stringify(before?.grades || before, null, 2));

  await setGradingScale(NEW_SCALE);
  console.log("Updated grading scale:", JSON.stringify(NEW_SCALE.grades, null, 2));
  console.log("Done. Broadsheets and report cards now grade on A/B/C/P/F.");
}

run().catch((error) => {
  console.error("Failed to update grading scale:", error?.message || error);
  process.exit(1);
});
