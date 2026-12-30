import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync(new URL("../dataflow.html", import.meta.url), "utf8");
const start = html.indexOf("function isMissing");
const end = html.indexOf("function buildAutoCleanPlan", start);
assert.ok(start >= 0 && end > start, "DataFlow quality functions must remain available in dataflow.html");
const context = { state: { headers: [], rows: [] } };
vm.createContext(context);
vm.runInContext(html.slice(start, end), context);

test("recognizes common missing-value markers", () => {
  for (const value of [null, undefined, "", "   ", "NULL", "(null)", "N/A", "#N/A"]) {
    assert.equal(context.isMissing(value), true, String(value));
  }
  assert.equal(context.isMissing("unknown"), false);
  assert.equal(context.isMissing(0), false);
});

test("parses numeric values conservatively", () => {
  assert.equal(context.numericValue("1,250.50"), 1250.5);
  assert.equal(context.numericValue("-42"), -42);
  assert.equal(context.numericValue("12x"), null);
  assert.equal(context.numericValue(""), null);
});

test("infers common column types without forcing mixed data into a type", () => {
  assert.equal(context.inferProfileType([10, "20", "30", 40, "N/A"]), "Numeric");
  assert.equal(context.inferProfileType(["2026-01-01", "2026-02-01", "2026-03-01"]), "Date");
  assert.equal(context.inferProfileType(["yes", "no", "true", "false"]), "Boolean");
  assert.equal(context.inferProfileType(["North", "South", "West"]), "Text");
  assert.equal(context.inferProfileType([10, "North", 20, "South"]), "Mixed");
});

test("calculates completeness, duplicate rows and typed-value validity", () => {
  context.state = {
    headers: ["amount"],
    rows: [
      { amount: 10 }, { amount: "20" }, { amount: 30 },
      { amount: 40 }, { amount: "bad" }, { amount: "N/A" },
      { amount: 10 }
    ]
  };
  const result = context.metrics();
  assert.equal(result.n, 7);
  assert.equal(result.c, 1);
  assert.equal(result.missing, 1);
  assert.equal(result.dupes, 1);
  assert.equal(result.completeness, 86);
  assert.equal(result.validity, 83);
  assert.equal(result.invalid, 1);
  assert.equal(result.nonmissing, 6);
});
