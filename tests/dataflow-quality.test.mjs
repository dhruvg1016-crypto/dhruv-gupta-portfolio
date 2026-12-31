import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync(new URL("../dataflow.html", import.meta.url), "utf8");
const worker = fs.readFileSync(new URL("../worker.js", import.meta.url), "utf8");
const start = html.indexOf("function isMissing");
const end = html.indexOf("var customRules", start);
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

test("automated cleaning scan counts only proposed changes without mutating source rows", () => {
  const fnStart = html.indexOf("function buildAutoCleanPlan");
  const fnEnd = html.indexOf("function renderAutoCleanPlan", fnStart);
  assert.ok(fnStart >= 0 && fnEnd > fnStart);
  vm.runInContext(html.slice(fnStart, fnEnd), context);
  const original = [
    { name: " Alice ", code: "N/A" },
    { name: "Bob", code: "NULL" },
    { name: " Alice ", code: "N/A" }
  ];
  context.state = { headers: ["name", "code"], rows: original };
  const plan = context.buildAutoCleanPlan();
  assert.equal(plan.trim, 2);
  assert.equal(plan.markers, 3);
  assert.equal(plan.duplicates, 1);
  assert.equal(plan.rows, 3);
  assert.equal(context.state.rows.length, 3);
  assert.equal(context.state.rows[0].name, " Alice ");
});

test("smart scan flags numeric IQR outliers and mixed date formats without changing values", () => {
  const fnStart = html.indexOf("function buildAutoCleanPlan");
  const fnEnd = html.indexOf("function renderAutoCleanPlan", fnStart);
  vm.runInContext(html.slice(fnStart, fnEnd), context);
  const rows = [
    { amount: 1, date: "2026-01-01" },
    { amount: 2, date: "2026-01-02" },
    { amount: 2, date: "01/03/2026" },
    { amount: 3, date: "01/04/2026" },
    { amount: 4, date: "2026-01-05" },
    { amount: 100, date: "2026-01-06" }
  ];
  context.state = { headers: ["amount", "date"], rows };
  const plan = context.buildAutoCleanPlan();
  assert.equal(plan.outliers, 1);
  assert.equal(plan.mixedDates, 1);
  assert.equal(context.state.rows[5].amount, 100);
});

test("popup HTML includes review preview and custom validation controls", () => {
  for (const id of ["validationColumn", "validationRule", "validationValue", "addValidationRule", "runValidationBtn", "exportFailedRowsBtn", "validationResults"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(html, /Before → after preview/);
  assert.match(html, /Potential numeric outliers/);
  assert.match(html, /Mixed date formats/);
});


test("all DataFlow preparation helpers stay inside the shared import state scope", () => {
  const firstScriptStart = html.indexOf("<script>");
  const firstScriptEnd = html.indexOf("</script>", firstScriptStart);
  const firstScript = html.slice(firstScriptStart, firstScriptEnd);
  assert.ok(firstScript.indexOf("function populatePrepColumns") < firstScript.lastIndexOf("})();"));
  assert.ok(firstScript.lastIndexOf("})();") > firstScript.indexOf("function populatePrepColumns"));
  assert.match(firstScript, /var \$=function\(id\)/);
});

test("embedded popup JavaScript parses", () => {
  const scriptStart = html.indexOf("<script>");
  const scriptEnd = html.indexOf("</script>", scriptStart);
  assert.ok(scriptStart >= 0 && scriptEnd > scriptStart);
  new vm.Script(html.slice(scriptStart + 8, scriptEnd));
});

test("popup exposes reusable cleaning recipe controls and safe load messaging", () => {
  assert.match(html, /id="saveRecipeBtn"/);
  assert.match(html, /id="loadRecipeInput"/);
  assert.match(html, /dataflow-cleaning-recipe/);
  assert.match(html, /No data has been changed/);
});

test("simple transformations are presented as one guided, compact control", () => {
  for (const id of ["transformColumn", "transformAction", "transformValue", "transformFind", "replaceOptions", "replaceMode", "replaceCase", "dateOptions", "dateSourceFormat", "dateOutputFormat", "previewTransformBtn", "applyTransformBtn", "transformHelp", "transformPreview"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  for (const action of ["Rename column", "Convert text to lowercase", "Convert text to UPPERCASE", "Convert text to Title Case", "Find and replace text", "Standardize date format", "Match whole cell", "Find inside text", "Remove column"]) {
    assert.ok(html.includes(action));
  }
  assert.match(html, /Simple transformations/);
  assert.match(html, /You can undo it afterwards/);
});

test("row filters are preview-only and provide beginner-friendly conditions", () => {
  for (const id of ["filterColumn", "filterOperator", "filterValue", "applyFilterBtn", "clearFilterBtn", "filterHelp"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  for (const condition of ["contains", "equals", "not_equals", "empty", "not_empty", "greater", "less"]) {
    assert.ok(html.includes('value="' + condition + '"'));
  }
  assert.match(html, /Filters only affect the preview/);
  assert.match(html, /Your data was not changed/);
  assert.match(html, /function applyRowFilter\(\)/);
  assert.match(html, /function clearRowFilter\(\)/);
});

test("quality report can be downloaded directly from the quality page", () => {
  assert.match(html, /Download TXT report/);
  assert.match(html, /data-export="report"/);
  assert.match(html, /DATAFLOW STUDIO — DATA QUALITY REPORT/);
});

test("data quality page explains detected cleaning issues and cautious treatments", () => {
  assert.match(html, /What needs attention\?/);
  assert.match(html, /id="cleaningSummary"/);
  assert.match(html, /id="cleanIssueCount"/);
  assert.match(html, /function renderCleaningSummary\(\)/);
  for (const label of ["Missing values", "Exact duplicate rows", "Values that do not match inferred types", "Extra spaces", "Text missing markers"]) {
    assert.ok(html.includes(label), "missing issue explanation: " + label);
  }
  assert.match(html, /Do not fill blindly/);
  assert.match(html, /before removing them/);
  assert.match(html, /Recommendations are guidance, not automatic changes/);
});

test("guided cleaning offers preview-first treatments and explicit duplicate confirmation", () => {
  for (const id of ["guidedCleaning", "guidedIssue", "guidedPreviewBtn", "guidedPreview", "guidedApplyBtn"]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  for (const action of ["trim", "markers", "duplicates"]) assert.ok(html.includes("action===\"" + action + "\""), "missing guided treatment: " + action);
  assert.match(html, /function renderGuidedCleaning\(\)/);
  assert.match(html, /function applyGuidedCleaning\(\)/);
  assert.match(html, /Remove .* exact duplicate rows\?/);
  assert.match(html, /commit\("Guided cleaning"/);
  assert.match(html, /No data changes until you apply a treatment/);
});


test("CSV parser handles quoted commas, escaped quotes and embedded line breaks", () => {
  const csvStart = html.indexOf("function parseCSV");
  const csvEnd = html.indexOf("function rowsFromMatrix", csvStart);
  const csvContext = {};
  vm.createContext(csvContext);
  vm.runInContext(html.slice(csvStart, csvEnd) + ";this.parseCSV=parseCSV;", csvContext);
  const parsed = csvContext.parseCSV('name,note\r\n"Ada, Lovelace","said ""hello"""\r\n"Line one\nLine two",ok');
  assert.deepEqual(Array.from(parsed[1]), ["Ada, Lovelace", 'said "hello"']);
  assert.deepEqual(Array.from(parsed[2]), ["Line one\nLine two", "ok"]);
});

test("CSV parser preserves trailing empty cells and skips completely blank lines", () => {
  const csvStart = html.indexOf("function parseCSV");
  const csvEnd = html.indexOf("function rowsFromMatrix", csvStart);
  const csvContext = {};
  vm.createContext(csvContext);
  vm.runInContext(html.slice(csvStart, csvEnd) + ";this.parseCSV=parseCSV;", csvContext);
  const parsed = csvContext.parseCSV("name,city,\nAda,London,\n\nGrace,,");
  assert.equal(parsed.length, 3);
  assert.deepEqual(Array.from(parsed[1]), ["Ada", "London", ""]);
  assert.deepEqual(Array.from(parsed[2]), ["Grace", "", ""]);
});

test("CSV parser rejects an unclosed quoted field instead of silently importing it", () => {
  const csvStart = html.indexOf("function parseCSV");
  const csvEnd = html.indexOf("function rowsFromMatrix", csvStart);
  const csvContext = {};
  vm.createContext(csvContext);
  vm.runInContext(html.slice(csvStart, csvEnd) + ";this.parseCSV=parseCSV;", csvContext);
  assert.throws(() => csvContext.parseCSV('name,note\nAda,"unfinished'), /unclosed quoted field/);
});

test("matrix import creates safe unique headers and fills short rows with blank cells", () => {
  const csvStart = html.indexOf("function parseCSV");
  const matrixEnd = html.indexOf("function loadFile", csvStart);
  const importContext = {};
  vm.createContext(importContext);
  vm.runInContext(html.slice(html.indexOf("function rowsFromMatrix", csvStart), matrixEnd) + ";this.rowsFromMatrix=rowsFromMatrix;", importContext);
  const result = importContext.rowsFromMatrix([["name", "name", ""], ["Ada", "Lovelace"]]);
  assert.deepEqual(Array.from(result.headers), ["name", "name (2)", "Column 3"]);
  assert.equal(result.rows[0]["Column 3"], "");
});

test("JSON import normalizes nested values, unions columns and rejects invalid records", () => {
  const helperStart = html.indexOf("function normalizeJSONRecords");
  const helperEnd = html.indexOf("function rowsFromMatrix", helperStart);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(html.slice(helperStart, helperEnd) + ";this.normalizeJSONRecords=normalizeJSONRecords;", ctx);
  const result = ctx.normalizeJSONRecords([{ id: 1, profile: { city: "Lucknow" } }, { id: 2, active: true }]);
  assert.deepEqual(Array.from(result.headers), ["id", "profile", "active"]);
  assert.equal(result.rows[0].profile, '{"city":"Lucknow"}');
  assert.equal(result.rows[1].profile, "");
  assert.equal(result.rows[1].active, true);
  assert.throws(() => ctx.normalizeJSONRecords([{ id: 1 }, null]), /Every item.*must be an object/);
  assert.throws(() => ctx.normalizeJSONRecords([{}, {}]), /named fields/);
  assert.throws(() => ctx.normalizeJSONRecords({ id: 1 }), /array of records/);
});

test("CSV parser rejects malformed quote placement and characters after closing quotes", () => {
  const csvStart = html.indexOf("function parseCSV");
  const csvEnd = html.indexOf("function normalizeJSONRecords", csvStart);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(html.slice(csvStart, csvEnd) + ";this.parseCSV=parseCSV;", ctx);
  assert.throws(() => ctx.parseCSV('name,note\nAd"a,x'), /unexpected quote/);
  assert.throws(() => ctx.parseCSV('name,note\n"Ada"x,test'), /characters after a closing quote/);
  assert.deepEqual(Array.from(ctx.parseCSV('name,note\n"Ada" ,ok')[1]), ["Ada", "ok"]);
});

test("Excel import has explicit guards for empty workbooks and ignores blank worksheet rows", () => {
  assert.match(html, /The Excel workbook has no worksheets/);
  assert.match(html, /The first Excel worksheet could not be opened/);
  assert.match(html, /blankrows:false/);
});

test("exports preserve commas, quotes, line breaks and nested JSON values", () => {
  const start = html.indexOf("function csvEscape");
  const end = html.indexOf("function exportData", start);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + ";this.csvEscape=csvEscape;", ctx);
  assert.equal(ctx.csvEscape('Ada, "A"'), '"Ada, ""A"""');
  assert.equal(ctx.csvEscape("line one\nline two"), '"line one\nline two"');
  assert.equal(ctx.csvEscape({ city: "Lucknow" }), '"{""city"":""Lucknow""}"');
});

test("grouped summaries count rows and aggregate numeric values without changing source data", () => {
  const start = html.indexOf("function transformDatasetAdvanced");
  const end = html.indexOf("function populateAdvancedTransformColumns", start);
  const ctx = { numericValue: value => value === "" || value == null || !Number.isFinite(Number(value)) ? null : Number(value), isMissing: value => value === "" || value == null };
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + ";this.transformDatasetAdvanced=transformDatasetAdvanced;", ctx);
  const rows = [{ team: "A", score: 4 }, { team: "A", score: 6 }, { team: "B", score: 3 }, { team: "B", score: "" }];
  const counted = ctx.transformDatasetAdvanced(rows, ["team", "score"], { action: "group", column: "team", aggregate: "count" });
  assert.deepEqual(Array.from(counted.headers), ["team", "Row count"]);
  assert.deepEqual(Array.from(counted.rows, row => [row.team, row["Row count"]]), [["A", 2], ["B", 2]]);
  const averaged = ctx.transformDatasetAdvanced(rows, ["team", "score"], { action: "group", column: "team", otherColumn: "score", aggregate: "average", name: "Mean score" });
  assert.deepEqual(Array.from(averaged.rows, row => [row.team, row["Mean score"]]), [["A", 5], ["B", 3]]);
  assert.equal(rows[0].score, 4);
  assert.throws(() => ctx.transformDatasetAdvanced([{ team: "A", score: "bad" }], ["team", "score"], { action: "group", column: "team", otherColumn: "score", aggregate: "sum" }), /not valid numbers/);
});

test("grouped summaries keep blank categories and empty numeric groups safe", () => {
  const start = html.indexOf("function transformDatasetAdvanced");
  const end = html.indexOf("function populateAdvancedTransformColumns", start);
  const ctx = { numericValue: value => value === "" || value == null || !Number.isFinite(Number(value)) ? null : Number(value), isMissing: value => value === "" || value == null };
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + ";this.transformDatasetAdvanced=transformDatasetAdvanced;", ctx);
  const result = ctx.transformDatasetAdvanced([{ category: "", amount: "" }, { category: "A", amount: "2" }], ["category", "amount"], { action: "group", column: "category", otherColumn: "amount", aggregate: "average" });
  assert.deepEqual(Array.from(result.rows, row => [row.category, row.Average]), [["(Blank)", ""], ["A", 2]]);
});

test("CSV export neutralizes spreadsheet formula injection in text values", () => {
  const start = html.indexOf("function csvEscape");
  const end = html.indexOf("function exportData", start);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + ";this.csvEscape=csvEscape;", ctx);
  assert.equal(ctx.csvEscape("=1+1"), "'=1+1");
  assert.equal(ctx.csvEscape("  @SUM(A1:A2)"), "'  @SUM(A1:A2)");
  assert.equal(ctx.csvEscape("-42"), "'-42");
  assert.equal(ctx.csvEscape(-42), "-42");
  assert.equal(ctx.csvEscape("ordinary text"), "ordinary text");
});

test("quality reports offer TXT, JSON and CSV export formats", () => {
  assert.match(html, /data-export="report-json"/);
  assert.match(html, /data-export="report-csv"/);
  assert.match(html, /reportType:"dataflow-quality-report"/);
  assert.match(html, /quality-report\.json/);
  assert.match(html, /quality-report\.csv/);
  assert.match(html, /activity:state\.actions\.map/);
});

test("quality reports include before-and-after metrics, validation and print exports", () => {
  assert.match(html, /function buildQualityReport\(\)/);
  assert.match(html, /function reportCSVRows\(report\)/);
  assert.match(html, /before:before,after:after/);
  assert.match(html, /data-export="report-pdf"/);
  assert.match(html, /@media print/);
  assert.match(html, /originalHeaders:state\.originalHeaders/);
});

test("DataFlow includes keyboard accessibility and reduced-motion support", () => {
  assert.match(html, /class="skip-link" href="#mainContent"/);
  assert.match(html, /id="mainContent" tabindex="-1"/);
  assert.match(html, /aria-label="DataFlow workspace"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /prefers-reduced-motion:reduce/);
  assert.match(html, /:focus-visible/);
});

test("saved projects reject oversized or structurally unsafe datasets", () => {
  const start = html.indexOf("function normalizeProjectPayload");
  const end = html.indexOf("function saveProject", start);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + ";this.normalizeProjectPayload=normalizeProjectPayload;", ctx);
  const valid = { projectType: "dataflow-studio", schemaVersion: 1, headers: ["name"], rows: [{ name: "A" }], original: [{ name: "A" }] };
  assert.equal(ctx.normalizeProjectPayload(valid).rows.length, 1);
  assert.throws(() => ctx.normalizeProjectPayload({ ...valid, rows: [{ name: "A", extra: "bad" }] }), /do not match/);
  assert.throws(() => ctx.normalizeProjectPayload({ ...valid, rows: [{ name: {} }] }), /do not match/);
  const renamed = { ...valid, headers: ["display_name"], originalHeaders: ["name"], rows: [{ display_name: "Ada" }], original: [{ name: "Ada" }] };
  assert.deepEqual(ctx.normalizeProjectPayload(renamed).originalHeaders, ["name"]);
});

test("large-file guard and paginated preview remain in place", () => {
  assert.match(html, /25\*1024\*1024/);
  assert.match(html, /var PAGE_SIZE=100/);
  assert.match(html, /slice\(start,start\+PAGE_SIZE\)/);
});

test("advanced transformations split, combine, sort and safely convert columns", () => {
  const start = html.indexOf("function transformDatasetAdvanced");
  const end = html.indexOf("function populateAdvancedTransformColumns", start);
  const ctx = { numericValue: v => { const n=Number(v); return String(v).trim()!==""&&Number.isFinite(n)?n:null; }, isMissing: v => v===null||v===undefined||String(v).trim()==="" };
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + ";this.transformDatasetAdvanced=transformDatasetAdvanced;", ctx);
  const rows = [{ full: "Ada Lovelace", age: "36", city: "London" }, { full: "Grace Hopper", age: "85", city: "New York" }];
  const split = ctx.transformDatasetAdvanced(rows, ["full", "age", "city"], { action: "split", column: "full", delimiter: " ", name: "first, last" });
  assert.deepEqual(Array.from(split.headers), ["first", "last", "age", "city"]);
  assert.equal(split.rows[0].first, "Ada");
  assert.equal(split.rows[0].last, "Lovelace");
  const combined = ctx.transformDatasetAdvanced(rows, ["full", "age", "city"], { action: "combine", column: "full", otherColumn: "city", separator: " - ", name: "person_location" });
  assert.equal(combined.rows[0].person_location, "Ada Lovelace - London");
  assert.equal(combined.headers.includes("full"), false);
  const sorted = ctx.transformDatasetAdvanced(rows, ["full", "age", "city"], { action: "sort", column: "age", direction: "desc" });
  assert.equal(sorted.rows[0].age, "85");
  const converted = ctx.transformDatasetAdvanced(rows, ["full", "age", "city"], { action: "number", column: "age" });
  assert.equal(converted.rows[0].age, 36);
  assert.throws(() => ctx.transformDatasetAdvanced([{ age: "unknown" }], ["age"], { action: "number", column: "age" }), /not valid numbers/);
  assert.throws(() => ctx.transformDatasetAdvanced(rows, ["full", "age", "city"], { action: "split", column: "full", delimiter: "", name: "first, last" }), /delimiter/);
});

test("saved DataFlow projects validate version, columns and original/current rows", () => {
  const start = html.indexOf("function normalizeProjectPayload");
  const end = html.indexOf("function saveProject", start);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + ";this.normalizeProjectPayload=normalizeProjectPayload;", ctx);
  const payload = { projectType: "dataflow-studio", schemaVersion: 1, fileName: "people.csv", headers: ["name", "age"], original: [{ name: "Ada", age: "36" }], rows: [{ name: "Ada", age: 36 }], actions: [{ label: "Convert", detail: "age to number" }] };
  const result = ctx.normalizeProjectPayload(payload);
  assert.deepEqual(Array.from(result.headers), ["name", "age"]);
  assert.equal(result.rows[0].age, 36);
  assert.equal(result.original[0].age, "36");
  assert.equal(result.actions[0].label, "Convert");
  assert.throws(() => ctx.normalizeProjectPayload({ ...payload, schemaVersion: 2 }), /version is not supported/);
  assert.throws(() => ctx.normalizeProjectPayload({ ...payload, headers: ["name", "name"] }), /unique/);
  assert.throws(() => ctx.normalizeProjectPayload({ ...payload, rows: [{ name: "Ada" }] }), /do not match/);
});


test("advanced transformations normalize text, extract characters, apply regex and round numbers", () => {
  const start = html.indexOf("function transformDatasetAdvanced");
  const end = html.indexOf("function populateAdvancedTransformColumns", start);
  const ctx = {
    numericValue: value => value === "" || value == null || !Number.isFinite(Number(String(value).replace(/,/g, ""))) ? null : Number(String(value).replace(/,/g, "")),
    isMissing: value => value === "" || value == null || (typeof value === "string" && !value.trim())
  };
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + ";this.transformDatasetAdvanced=transformDatasetAdvanced;", ctx);
  const rows = [{ text: "  A   B!!  ", code: "AB-123x", amount: 12.345 }, { text: "Hi,  there", code: "x9y8", amount: 2.1 }];
  const run = (action, column, extra = {}) => ctx.transformDatasetAdvanced(rows, ["text", "code", "amount"], { action, column, ...extra });
  assert.equal(run("spaces", "text").rows[0].text, "A B!!");
  assert.equal(run("punctuation", "text").rows[0].text, "  A   B  ");
  assert.equal(run("digits", "code").rows[0].code, "123");
  assert.equal(run("letters", "code").rows[0].code, "ABx");
  assert.equal(run("regex", "text", { delimiter: "\\s+", name: "_" }).rows[0].text, "_A_B!!_");
  assert.equal(run("round", "amount", { precision: 2 }).rows[0].amount, 12.35);
  assert.equal(rows[0].text, "  A   B!!  ", "source rows must remain unchanged");
  assert.throws(() => run("regex", "text", { delimiter: "[", name: "" }), /regular expression is invalid/);
  assert.throws(() => run("round", "text", { precision: 2 }), /non-numeric values/);
});

test("advanced transformation UI exposes expanded text and numeric operations", () => {
  for (const action of ["spaces", "punctuation", "digits", "letters", "regex", "round"]) {
    assert.match(html, new RegExp('value="' + action + '"'));
  }
  assert.match(html, /advancedPrecision/);
  assert.match(html, /regular expression pattern/i);
  assert.match(html, /Extracted digits from/);
});

test("advanced preparation exposes bulk duplicate, missing, type, contact and date tools", () => {
  for (const id of ["advancedPrepWorkbench", "prepOperation", "prepColumn", "prepOption", "prepPreviewBtn", "prepApplyBtn", "prepPreview"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing advanced preparation control: " + id);
  }
  for (const label of ["Find similar duplicate records", "Fill missing values in a column", "Convert column data type", "Standardise email addresses", "Standardise phone numbers", "Parse and standardise dates"]) {
    assert.ok(html.includes(label));
  }
});
test("advanced preparation similarity and explicit date parsing are conservative", () => {
  const start = html.indexOf("function prepLevenshtein");
  const end = html.indexOf("function prepConfig", start);
  assert.ok(start >= 0 && end > start);
  const context = { };
  vm.createContext(context);
  vm.runInContext(html.slice(start, end), context);
  assert.ok(context.prepSimilarity("Alice Smith", "Alicia Smith") > 0.8);
  assert.equal(context.prepDate("31/12/2026", "dmy"), "2026-12-31");
  assert.equal(context.prepDate("31/12/2026", "mdy"), null);
  assert.equal(context.prepDate("2026-02-30", "ymd"), null);
});

test("advanced shaping controls support conditional edits, calculated columns and column reordering", () => {
  for (const id of ["advancedShapingWorkbench", "shapeAction", "shapeColumn", "shapeOperator", "shapeValue", "shapeReplacement", "shapeName", "shapeOther", "shapeCalc", "shapeDirection", "shapePreviewBtn", "shapeApplyBtn"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing shaping control: " + id);
  }
  assert.match(html, /Conditional value replacement/);
  assert.match(html, /Create calculated column/);
  assert.match(html, /Reorder a column/);
});

test("advanced data shaping adds conditional, calculated and reorder operations", () => {
  for (const id of ["advancedShapingWorkbench", "shapeAction", "shapeColumn", "shapeOperator", "shapeValue", "shapeReplacement", "shapeName", "shapeOther", "shapeCalc", "shapeDirection", "shapePreviewBtn", "shapeApplyBtn"]) assert.ok(html.includes('id="' + id + '"'));
});
test("row filtering supports two conditions with AND or OR logic", () => {
  for (const id of ["filterLogic", "filterColumn2", "filterOperator2", "filterValue2"]) assert.ok(html.includes('id="' + id + '"'));
  assert.match(html, /Match ALL conditions \(AND\)/);
  assert.match(html, /Match ANY condition \(OR\)/);
});
test("dataset merge offers left, inner, right and full join modes", () => {
  for (const label of ["Left join", "Inner join", "Right join", "Full join"]) assert.ok(html.includes(label));
});

test("advanced reshape workbench exposes pivot and unpivot controls", () => {
  for (const id of ["reshapeWorkbench", "reshapeMode", "reshapeKey", "reshapeCategory", "reshapeValue", "reshapeAgg", "reshapeColumns", "reshapeAttributeName", "reshapeValueName", "reshapePreviewBtn", "reshapeApplyBtn"]) assert.ok(html.includes('id="' + id + '"'));
  assert.match(html, /Pivot · categories become columns/);
  assert.match(html, /Unpivot · columns become rows/);
});

test("large CSV parsing and row conversion handle 100,000 records", () => {
  const start = html.indexOf("function parseCSV");
  const end = html.indexOf("function loadFile", start);
  assert.ok(start >= 0 && end > start);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + ";this.parseCSV=parseCSV;this.rowsFromMatrix=rowsFromMatrix;", ctx);
  const count = 100000;
  const lines = ["id,name,amount"];
  for (let i = 1; i <= count; i++) lines.push(i + ",Person " + i + "," + (i * 1.25));
  const matrix = ctx.parseCSV(lines.join("\n"));
  const parsed = ctx.rowsFromMatrix(matrix);
  assert.equal(parsed.rows.length, count);
  assert.equal(parsed.headers.length, 3);
  assert.equal(parsed.rows[0].id, "1");
  assert.equal(parsed.rows[count - 1].name, "Person " + count);
});
test("large dataset import enforces the documented 25 MB, one-million-row and 10,000-column limits", () => {
  assert.match(html, /up to 25 MB · up to 1 million rows/);
  assert.match(html, /file\.size>25\*1024\*1024/);
  assert.match(html, /parsed\.headers\.length>10000/);
  assert.match(html, /parsed\.rows\.length>1000000/);
});


test("advanced scan handles a large dataset and counts row-level cleaning issues", () => {
  const fnStart = html.indexOf("function buildAutoCleanPlan");
  const fnEnd = html.indexOf("function renderAutoCleanPlan", fnStart);
  const ctx = {
    isMissing: value => value === null || value === undefined || (typeof value === "string" && ["", "null", "(null)", "n/a", "#n/a"].includes(value.trim().toLowerCase())),
    numericValue: value => { const n = Number(String(value).replace(/,/g, "")); return String(value).trim() !== "" && Number.isFinite(n) ? n : null; },
    inferProfileType: values => values.length && values.every(value => Number.isFinite(Number(value))) ? "Numeric" : "Text"
  };
  vm.createContext(ctx);
  vm.runInContext(html.slice(fnStart, fnEnd) + ";this.buildAutoCleanPlan=buildAutoCleanPlan;", ctx);
  const rows = Array.from({ length: 20000 }, (_, i) => ({
    name: i % 100 === 0 ? " Person " + i + " " : "Person " + i,
    note: i % 250 === 0 ? "N/A" : "ok",
    amount: String(i)
  }));
  rows.push({ name: "Person 1", note: "ok", amount: "1" });
  rows.push({ name: "", note: "  ", amount: "" });
  ctx.state = { headers: ["name", "note", "amount"], rows };
  const plan = ctx.buildAutoCleanPlan();
  assert.equal(plan.rows, 20002);
  assert.equal(plan.columns, 3);
  assert.equal(plan.trim, 201);
  assert.equal(plan.markers, 80);
  assert.equal(plan.emptyRows, 1);
  assert.equal(plan.duplicates, 1);
});


test("DataFlow offers sample datasets, import feedback, session summary and mobile-friendly controls", () => {
  for (const id of ["importFeedback", "importProgress", "importError", "sessionSummary", "sessionSummaryStatus"]) assert.ok(html.includes('id="' + id + '"'));
  for (const sample of ["customers", "sales", "students"]) assert.match(html, new RegExp('data-sample="' + sample + '"'));
  assert.match(html, /function setImportProgress/);
  assert.match(html, /function showImportError/);
  assert.match(html, /function renderSessionSummary/);
  assert.match(html, /Last export:/);
  assert.match(html, /max-width:680px\).*\.import-feedback progress/s);
});

test("goal assistant is review-first, keeps calculations local and supports separate analysis exports", () => {
  for (const id of ["assistantForm", "assistantPrompt", "assistantChat", "assistantPlan", "assistantResults", "assistantStatus"]) assert.ok(html.includes('id="' + id + '"'));
  assert.match(html, /Your request, recent chat context and column names\/types go to the AI service/);
  assert.match(html, /function assistantSchema\(\)/);
  assert.match(html, /function runAssistantPlan\(\)/);
  assert.match(html, /function buildAssistantTask\(task\)/);
  assert.match(html, /monthly_sum/);
  assert.match(html, /Download analysis results \(JSON\)/);
  assert.match(html, /Your source dataset was not changed/);
});
test("AI planning endpoint uses server-side credentials and validates requested columns and operations", () => {
  const worker = fs.readFileSync(new URL("../worker.js", import.meta.url), "utf8");
  assert.match(worker, /url\.pathname === "\/api\/data-assistant"/);
  assert.match(worker, /env\.OPENAI_API_KEY/);
  assert.match(worker, /api\.openai\.com\/v1\/responses/);
  assert.match(worker, /json_schema/);
  assert.match(worker, /allowedColumns\.has\(task\.metricColumn\)/);
  assert.match(worker, /allowedColumns\.has\(task\.groupBy\)/);
  assert.match(worker, /monthly_sum/);
});

test("AI analysis runner groups monthly totals only for strict ISO dates", () => {
  const start = html.indexOf("function buildAssistantTask");
  const end = html.indexOf("function runAssistantPlan", start);
  assert.ok(start >= 0 && end > start);
  const ctx = {
    state: { headers: ["order_date", "revenue"], rows: [
      { order_date: "2026-01-03", revenue: 10 },
      { order_date: "2026-01-18", revenue: 15 },
      { order_date: "2026-02-01", revenue: 20 }
    ] },
    numericValue: value => Number.isFinite(Number(value)) && String(value).trim() !== "" ? Number(value) : null,
    isMissing: value => value === null || value === undefined || String(value).trim() === ""
  };
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + ";this.buildAssistantTask=buildAssistantTask;", ctx);
  const result = ctx.buildAssistantTask({ operation: "monthly_sum", metricColumn: "revenue", groupBy: "order_date", label: "Monthly revenue" });
  assert.deepEqual(Array.from(result.rows, row => [row.Month, row["Total revenue"]]), [["2026-01", 25], ["2026-02", 20]]);
  ctx.state.rows[0].order_date = "03/01/2026";
  assert.throws(() => ctx.buildAssistantTask({ operation: "monthly_sum", metricColumn: "revenue", groupBy: "order_date", label: "Monthly revenue" }), /non-ISO or ambiguous dates/);
});
test("Cloudflare Worker module parses and exports its fetch handler", async () => {
  const worker = await import("../worker.js");
  assert.equal(typeof worker.default.fetch, "function");
});

test("intelligent model package includes reusable source rows, relationship diagnostics and bridge design notes", () => {
  assert.match(html, /dataflow-portable-model-package/);
  assert.match(html, /Download complete model package/);
  assert.match(html, /headers:source\?source\.headers:\[\]/);
  assert.match(html, /rows:source\?source\.rows:\[\]/);
  assert.match(html, /function imRelationshipDiagnostics/);
  assert.match(html, /leftOnlyKeys:leftOnly/);
  assert.match(html, /rightOnlyKeys:rightOnly/);
  assert.match(html, /bridgeTablePlans/);
  assert.match(html, /design_recommendation_not_materialized/);
  assert.match(html, /No Power BI PBIX or Tableau workbook is generated/);
});
test("intelligent modelling export controls remain separate and source-safe", () => {
  assert.match(html, /Download SQL schema/);
  assert.match(html, /Download table data \(CSV\)/);
  assert.match(html, /Download Excel workbook/);
  assert.match(html, /source data is not changed/i);
});

test("DataFlow removes the BI planning panel but keeps reusable glossary definitions", () => {
  assert.doesNotMatch(html, /Business understanding & BI planning/);
  assert.doesNotMatch(html, /id="biAnalyseBtn"/);
  assert.match(html, /Business glossary & KPI definitions/);
  assert.match(html, /window\.dataflowBusinessKnowledge/);
});

test("business knowledge library supports reusable approved field and KPI definitions", () => {
  for (const id of ["biKnowledge", "biKnowledgeDataset", "biKnowledgeField", "biKnowledgeMeaning", "biKnowledgeKpi", "biKnowledgeAggregation", "biKnowledgeDefinition", "biKnowledgeSave", "biKnowledgeExport", "biKnowledgeImportFile", "biKnowledgeList"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing semantic knowledge control: " + id);
  }
  assert.match(html, /dataflow-business-knowledge-v1/);
  assert.match(html, /localStorage\.setItem/);
  assert.match(html, /localStorage\.getItem/);
  assert.match(html, /function biSaveKnowledgeEntry/);
  assert.match(html, /function biImportKnowledge/);
  assert.match(html, /function biExportKnowledge/);
  assert.match(html, /window\.dataflowBusinessKnowledge/);
  assert.match(html, /approved:true/);
  assert.match(html, /aggregation:aggregation/);
  assert.match(html, /Dataset rows are never stored here/);
});
test("semantic knowledge import validates schema and restricts KPI aggregation operations", () => {
  const start = html.indexOf("function biNormKey");
  const end = html.indexOf("function biExportKnowledge", start);
  assert.ok(start >= 0 && end > start);
  const ctx = { localStorage: { getItem: () => null }, $: () => ({ textContent: "" }) };
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + ";this.biValidateKnowledge=biValidateKnowledge;", ctx);
  const valid = { format: "dataflow-business-knowledge", version: 1, definitions: [{ field: "net_sales", meaning: "Net sales after returns", kpiName: "Net sales", aggregation: "sum" }] };
  assert.equal(ctx.biValidateKnowledge(valid).definitions[0].aggregation, "sum");
  assert.throws(() => ctx.biValidateKnowledge({ ...valid, definitions: [{ ...valid.definitions[0], aggregation: "run arbitrary code" }] }), /invalid field, meaning or aggregation/);
  assert.throws(() => ctx.biValidateKnowledge({ ...valid, version: 99 }), /not a supported/);
});


test("Data Analyst Academy teaches cleaning, transformation, aggregation and modelling", () => {
  assert.match(html, /data-view="academy"/);
  assert.match(html, /id="academy"/);
  assert.match(html, /DATA ANALYST KNOWLEDGE CENTRE/);
  for (const topic of ["cleaning", "transformation", "aggregation", "modelling"]) {
    assert.match(html, new RegExp(topic + ":\\{title:"));
  }
  for (const id of ["academyTitle", "academySubtitle", "academyConcepts", "academyWorkflow", "academyMistakes", "academyExample", "academyQuestion", "academyChoices", "academyFeedback"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing academy element " + id);
  }
  assert.match(html, /function academyRender/);
  assert.match(html, /average of averages/i);
  assert.match(html, /referential integrity/);
  assert.match(html, /A join to a supposedly unique customer dimension should not multiply order rows/);
  assert.match(html, /A KPI needs a business objective, formula, population, filters, time period, owner, target/);
});
test("Data Analyst Academy provides complete knowledge paths and quiz metadata", () => {
  const start=html.indexOf("var academyLessons=");
  const end=html.indexOf("function academyRender",start);
  assert.ok(start>=0 && end>start);
  const ctx={};
  vm.createContext(ctx);
  vm.runInContext(html.slice(start,end)+";this.academyLessons=academyLessons;",ctx);
  for(const key of ["cleaning","transformation","aggregation","modelling"]) {
    assert.ok(ctx.academyLessons[key].concepts.length>=5);
    assert.ok(ctx.academyLessons[key].workflow.length>=5);
    assert.ok(ctx.academyLessons[key].mistakes.length>=4);
    assert.equal(ctx.academyLessons[key].choices.length,3);
    assert.ok(ctx.academyLessons[key].answer>=0 && ctx.academyLessons[key].answer<3);
  }
});

test("stage-aware AI advisor supports all analyst workflow areas and uses saved semantic definitions", () => {
  for (const stage of ["overall", "cleaning", "transformation", "aggregation", "modelling", "business"]) {
    assert.match(html, new RegExp('<option value="' + stage + '">'));
  }
  assert.match(html, /id="cleaningAiRun"/);
  assert.match(html, /ask\("transformation",transformPrompt\)/);
  assert.match(html, /id="cleaningAiPrompt"/);
  assert.match(html, /AI recommendations/);
  assert.match(html, /requires your approval before changing data/i);
  assert.match(html, /stage:\$\("assistantStage"\)\.value/);
  assert.match(html, /businessKnowledge:window\.dataflowBusinessKnowledge/);
  assert.match(html, /forColumns:function\(names\)/);
});
test("AI connection check and Worker status endpoint expose configuration without revealing secrets", async () => {
  assert.match(html, /assistantCheckConnection/);
  assert.match(html, /api\/data-assistant\/status/);
  const worker = await import("../worker.js");
  const allowed = new Request("https://worker.test/api/data-assistant/status", { headers: { origin: "https://deploy-preview-48--dhruv-gupta-portfolio-tr4t.netlify.app" } });
  const response = await worker.default.fetch(allowed, {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { configured: false, model: "gpt-4o-mini" });
  const blocked = new Request("https://worker.test/api/data-assistant/status", { headers: { origin: "https://untrusted.example" } });
  const denied = await worker.default.fetch(blocked, {});
  assert.equal(denied.status, 403);
});
test("modelling upload accepts a multi-file selection with more than two datasets total", () => {
  const input = html.match(/<input id="modelFiles"[^>]*>/);
  assert.ok(input, "modelling file input must exist");
  assert.ok(input[0].includes("multiple"), "modelling file input must allow selecting multiple files");
  assert.ok(html.includes("function addModelFiles(files)"));
  assert.ok(html.includes("Array.from(files||[])"));
  assert.ok(html.includes("Promise.all(list.map(function(file)"));
  assert.ok(html.includes("parsedFiles.forEach(function(source){if(addModelSource(source))added++"));
});

test("intelligent modelling detects relationships across three datasets, not just two", () => {
  const start = html.indexOf("function imNorm");
  const end = html.indexOf("function imRender", start);
  assert.ok(start >= 0 && end > start, "intelligent relationship engine must be present");
  const ctx = {
    modelSources: [
      { name: "sales.csv", headers: ["CustomerID", "Region"], rows: [
        { CustomerID: "C001", Region: "North" }, { CustomerID: "C002", Region: "South" },
        { CustomerID: "C001", Region: "North" }, { CustomerID: "C003", Region: "West" },
        { CustomerID: "C004", Region: "South" }
      ] },
      { name: "customers.csv", headers: ["CustomerID", "CustomerName"], rows: [
        { CustomerID: "C001", CustomerName: "Ada" }, { CustomerID: "C002", CustomerName: "Ben" },
        { CustomerID: "C003", CustomerName: "Cora" }, { CustomerID: "C004", CustomerName: "Dev" }
      ] },
      { name: "regions.csv", headers: ["Region", "RegionName"], rows: [
        { Region: "North", RegionName: "North Region" }, { Region: "South", RegionName: "South Region" },
        { Region: "West", RegionName: "West Region" }
      ] }
    ],
    modelCommonColumns: []
  };
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end), ctx);
  const profiles = ctx.modelSources.map(source => ({ name: source.name, columns: source.headers.map(name => ({ name })) }));
  const relationships = [];
  for (let i = 0; i < profiles.length; i++) for (let j = i + 1; j < profiles.length; j++) {
    relationships.push(...ctx.imRelationship(profiles[i], profiles[j]));
  }
  assert.equal(relationships.length, 2);
  assert.ok(relationships.some(r => r.leftColumns.includes("CustomerID") || r.rightColumns.includes("CustomerID")));
  assert.ok(relationships.some(r => r.leftColumns.includes("Region") || r.rightColumns.includes("Region")));
  assert.ok(relationships.every(r => r.cardinality === "many-to-one" && r.coverage === 100));
});

test("intelligent modelling uses the real modelling workspace and requires explicit relationship selection", () => {
  assert.match(html, /window\.dataflowModelWorkspace=\{getSources:function\(\)\{return modelSources\}/);
  assert.match(html, /modelSources=modelWorkspace\.getSources\(\)/);
  assert.match(html, /modelCommonColumns=modelWorkspace\.getCommonColumns\(\)/);
  assert.match(html, /modelWorkspace\.setAnalysis\(relations,multiModelDefinition\)/);
  assert.match(html, /check\.checked=false;r\.accepted=false/);
  assert.doesNotMatch(html, /addEventListener\("click",analyseMultipleDatasets\)/);
});
test("AI Worker validates stage-specific guidance and prevents non-aggregation execution tasks", async () => {
  const worker = await import("../worker.js");
  const source = fs.readFileSync(new URL("../worker.js", import.meta.url), "utf8");
  assert.match(source, /approvedBusinessDefinitions: businessKnowledge/);
  assert.match(source, /invalidGuidance/);
  assert.match(source, /stage !== "aggregation" && plan\.tasks\.length > 0/);
  assert.match(source, /requiresApproval/);
  assert.match(source, /ALLOWED_ORIGINS/);
  assert.equal(typeof worker.default.fetch, "function");
});


test("aggregation offers standard defaults and fully manual local calculation controls", () => {
  for (const id of ["manualAggregationWorkbench", "manualAggPreset", "manualAggOperation", "manualAggMetric", "manualAggGroup", "manualAggLimit", "manualAggRun", "manualAggOutput"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing local aggregation control: " + id);
  }
  assert.match(html, /Standard defaults/);
  assert.match(html, /Manual setup/);
  assert.match(html, /function applyManualAggPreset/);
  assert.match(html, /op\.value=dimension\?"group_sum":date\?"monthly_sum":"total_sum"/);
  assert.match(html, /function runManualAggregation/);
  assert.match(html, /buildAssistantTask\(task\)/);
  assert.match(html, /refreshManualAggregationColumns\(\)/);
});
test("AI endpoint rate limiter blocks requests after its configured rolling window limit", async () => {
  const { LoginGuard } = await import("../worker.js");
  const data = new Map();
  const storage = { get: async key => data.get(key), put: async (key, value) => data.set(key, value), delete: async key => data.delete(key) };
  const limiter = new LoginGuard({ storage });
  const check = () => limiter.fetch(new Request("https://guard/ai-check?key=hashed-ip")).then(r => r.json());
  const hit = () => limiter.fetch(new Request("https://guard/ai-hit?key=hashed-ip", { method: "POST" })).then(r => r.json());
  assert.equal((await check()).blocked, false);
  for (let i = 0; i < 30; i++) await hit();
  const blocked = await check();
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.remaining, 0);
});
test("DataFlow mode choices preserve existing safe defaults and manual review controls", () => {
  assert.match(html, /data-view="cleaning"/);
  assert.match(html, /id="cleanModeBasic"/);
  assert.match(html, /id="cleanModeAdvanced"/);
  assert.match(html, /Apply recommended changes/);
  assert.match(html, /Preview AI changes/);
  assert.match(html, /Apply reviewed changes/);
  assert.match(html, /Relationships — select those to include/);
  assert.match(html, /Build model & export for BI platforms/);
  assert.match(html, /function modelZip\(files\)/);
  assert.match(html, /function exportBuiltModel\(relations\)/);
  assert.match(html, /dataflow-bi-model\.zip/);
  assert.match(html, /foreignKeyEnforced:referentiallyValid/);
  assert.match(html, /orphanKeyCount:orphanCount/);
});


test("AI cleaning and transformation proposals are local, profiled, previewed and explicitly approved", () => {
  assert.match(html, /function assistantQualityProfile\(\)/);
  assert.match(html, /numericConvertible:numericConvertible/);
  assert.match(html, /booleanConvertible:booleanConvertible/);
  assert.match(html, /profile:assistantQualityProfile\(\)/);
  assert.match(html, /function previewAssistantChanges\(\)/);
  assert.match(html, /function renderAssistantChangePreview\(\)/);
  assert.match(html, /function applyAssistantChanges\(\)/);
  assert.match(html, /Preview AI changes/);
  assert.match(html, /Apply reviewed changes/);
  assert.match(html, /your dataset has not changed/i);
  assert.match(html, /source rows and cell values stay in this browser/i);
  assert.match(html, /AI-assisted /);
});
test("AI Worker restricts cleaning and transformation to allow-listed operations and validates fields", async () => {
  const worker = await import("../worker.js");
  const source = fs.readFileSync(new URL("../worker.js", import.meta.url), "utf8");
  for (const op of ["trim_whitespace", "normalize_missing_markers", "remove_empty_rows", "deduplicate_exact_rows", "convert_numeric", "normalize_boolean", "lowercase", "uppercase", "title_case", "replace_exact", "replace_contains", "round_numeric"]) {
    assert.ok(source.includes('"' + op + '"'), "missing supported AI change operation " + op);
  }
  assert.match(source, /changeOperations\[stage\]/);
  assert.match(source, /invalidChanges/);
  assert.match(source, /allowedColumns\.has\(change\.column\)/);
  assert.match(source, /approvedBusinessDefinitions: businessKnowledge/);
  assert.match(source, /qualityProfile: profile/);
  assert.ok(source.includes("sampledRows: Number.isSafeInteger(body.profile.sampledRows)"));
  assert.equal(typeof worker.default.fetch, "function");
});
test("AI change preview blocks identifier numeric conversion and unsafe mixed-value conversions", () => {
  assert.match(html, /id\|code\|zip\|postal\|phone\|mobile\|account\|sku\|ssn/);
  assert.match(html, /some\(function\(v\)\{return numericValue\(v\)===null\}\)/);
  assert.match(html, /recognized yes\/no value/);
  assert.match(html, /contains non-numeric values/);
});


test("AI profiling samples at most 20,000 rows and reports the sample size", () => {
  assert.ok(html.includes("slice(0,20000)"));
  assert.ok(html.includes("sampledRows:sample.length"));
});

test("SQL workspace provides local SQLite import, dataset packaging, query and exports", () => {
  const sql = fs.readFileSync(new URL("../dataflow-sql.js", import.meta.url), "utf8");
  assert.match(html, /id="data"[\s\S]*id="sqlWorkspacePanel"/);
  assert.doesNotMatch(html, /data-view="sql"/);
  assert.match(html, /id="sqlEditor"/);
  assert.match(html, /id="sqlDataUpload"/);
  assert.match(html, /id="sqlSendToCleaning"/);
  assert.match(html, /id="sqlBuildDb"/);
  assert.match(html, /id="sqlFileInput"/);
  assert.match(html, /id="sqlDownloadDb"/);
  assert.match(sql, /sql-wasm\.js/);
  assert.match(sql, /new lib\.Database/);
  assert.match(sql, /new Uint8Array\(r\.result\)/);
  assert.match(sql, /SELECT|WITH/);
  assert.match(sql, /INSERT\|UPDATE\|DELETE/);
  assert.match(sql, /dataflow-query-results\.csv/);
  assert.match(sql, /dataflow-local-database\.sqlite/);
  assert.match(sql, /b\.parseFile\(file\)/);
  assert.match(sql, /acceptQueryResult\(last\.columns,last\.values/);
  new vm.Script(sql);
});
test("SQL workspace documents local-only processing and read-only query restrictions", () => {
  assert.match(html, /temporary SQLite database in this browser/);
  assert.match(html, /Read-only · SELECT \/ WITH/);
  assert.match(html, /Live connections to remote MySQL \/ PostgreSQL \/ SQL Server databases are not enabled yet/);
  assert.match(html, /show up to 5,000 preview rows and support CSV export or transfer of up to 100,000 rows/);
});

test("DataFlow keeps SQL extraction and exports inside Data Import and follows clean-model-aggregate order", () => {
  const importView = html.indexOf('id="data"');
  const sqlPanel = html.indexOf('id="sqlWorkspacePanel"');
  const cleanView = html.indexOf('id="cleaning"');
  assert.ok(importView >= 0 && sqlPanel > importView && cleanView > sqlPanel);
  assert.doesNotMatch(html, /data-view="sql"/);
  const importStep = html.indexOf("01 / IMPORT");
  const cleanStep = html.indexOf("02 / PREPARE");
  const modelStep = html.indexOf("03 / MODEL");
  const aggregateStep = html.indexOf("04 / AGGREGATE");
  assert.ok(importStep < cleanStep && cleanStep < modelStep && modelStep < aggregateStep);
  assert.match(html, /acceptQueryResult:function/);
  assert.match(html, /Continue to Data Modelling/);
  assert.match(html, /Continue to Data Aggregation/);
});

test("DataFlow connects import, preparation, modelling and aggregation in sequence", () => {
  const importStep = html.indexOf('data-view="data"><span class="ico">▦</span>01 · Data Import');
  const cleanStep = html.indexOf('data-view="cleaning"><span class="ico">✧</span>02 · Cleaning & Transformation');
  const modelStep = html.indexOf('data-view="model"><span class="ico">◇</span>03 · Data Modelling');
  const aggregateStep = html.indexOf('data-view="aggregation"><span class="ico">▤</span>04 · Data Aggregation');
  assert.ok(importStep >= 0 && importStep < cleanStep && cleanStep < modelStep && modelStep < aggregateStep);
  assert.match(html, /go\(launchCleaning\?"automatedWorkspace":selectedPrepMode==="manualBasic"\?"clean":selectedPrepMode==="manualAdvanced"\?"transform":selectedPrepMode==="basic"\?"basic":selectedPrepMode==="advanced"\?"clean":"data"\)/);
  assert.match(html, /function addCurrentDatasetToModel\(\)[\s\S]*?addModelSource\(/);
  assert.match(html, /Review your prepared dataset in Data Modelling, then continue to aggregation/);
  assert.match(html, /id="aggregationDatasetSelect"/);
  assert.match(html, /function renderAggregation\(\)[\s\S]*?modelSources\.forEach\(function\(source,index\)/);
  assert.match(html, /picker\.onchange=function\(\)\{/);
  assert.match(html, /function useModelSourceForAggregation\(index\)[\s\S]*?state\.rows=clone\(source\.rows\)[\s\S]*?state\.headers=source\.headers\.slice\(\)[\s\S]*?go\("aggregation"\)/);
  assert.match(html, /STEP 03 · STRUCTURE YOUR DATA/);
  assert.match(html, /STEP 04 · ANSWER A BUSINESS QUESTION/);
  assert.match(html, /if\(id==="model"\)\{renderModelSources\(\);if\(modelSources\.length&&!multiModelDefinition&&\$\("autoModelBtn"\)\)\$\("autoModelBtn"\)\.click\(\)\}/);
  assert.match(html, /Continue to Data Modelling →/);
});

test("DataFlow end-to-end test lab is linked, uses a messy fixture, checks expected calculations and has valid JavaScript", () => {
  const lab = fs.readFileSync(new URL("../dataflow-e2e-test.html", import.meta.url), "utf8");
  assert.match(html, /dataflow-e2e-test\.html/);
  assert.match(lab, /e2e-sales\.csv/);
  assert.match(lab, /e2e-customers\.csv/);
  assert.match(lab, /Expected North 320\.50, South 80\.00, West 50\.00/);
  assert.match(lab, /dataflowSqlBridge\.getSources\(\)/);
  assert.match(lab, /after \"\+Math\.round\(\(Date\.now\(\)-start\)\/1000\)\+\"s/);
  assert.match(lab, /DataFlow app\",45000\)/);
  assert.match(lab, /autoModelBtn/);
  const openTag = "<script>";
  const closeTag = "</script>";
  const scriptStart = lab.indexOf(openTag);
  const scriptEnd = lab.indexOf(closeTag, scriptStart);
  assert.ok(scriptStart >= 0 && scriptEnd > scriptStart);
  assert.doesNotThrow(() => new Function(lab.slice(scriptStart + openTag.length, scriptEnd)));
});


test("modelling import expands every populated Excel worksheet into its own dataset", () => {
  assert.match(html, /function readExcelAllSheets\(file\)/);
  assert.match(html, /wb\.SheetNames\.forEach\(function\(sheetName\)/);
  assert.match(html, /parsed\.headers\.length&&parsed\.rows\.length/);
  assert.match(html, /readExcelAllSheets\(file\)\.then\(resolve\)/);
  assert.match(html, /parsedSheets\.map\(function\(parsed\)/);
  assert.match(html, /file\.name\+" · "\+parsed\.sheetName/);
  assert.match(html, /Added "\+added\+" prepared table\(s\) from "\+list\.length\+" file\(s\)/);
});


test("intelligent model keys and one-side cardinality require exact uniqueness", () => {
  assert.match(html, /p\.uniqueness===1&&p\.coverage>=\.8/);
  assert.match(html, /ka\.valid>0&&ka\.uniqueness===1/);
  assert.match(html, /kb\.valid>0&&kb\.uniqueness===1/);
  assert.match(html, /card=ua&&ub\?"one-to-one":ua\?"one-to-many":ub\?"many-to-one":"many-to-many"/);
});


test("model relationship suggestions require exact non-missing key uniqueness", () => {
  assert.match(html, /validA=rowsA\.filter\(function\(r\)\{return !isMissing\(r\[colA\]\)\}\)\.length,validB=rowsB\.filter\(function\(r\)\{return !isMissing\(r\[colB\]\)\}\)\.length,uniqueA=validA>0&&valsA\.size===validA,uniqueB=validB>0&&valsB\.size===validB/);
  assert.doesNotMatch(html, /valsA\.size\/Math\.max\(1,rowsA\.length\)>=\.98/);
  assert.doesNotMatch(html, /valsB\.size\/Math\.max\(1,rowsB\.length\)>=\.98/);
});

test("BI model package contains explicit PostgreSQL and MySQL SQL scripts", () => {
  assert.match(html, /dataflow-bi-model-postgresql\.sql/);
  assert.match(html, /dataflow-bi-model-mysql\.sql/);
  assert.match(html, /postgresSql\.replace\(\/"\(\[A-Za-z0-9_\]\+\)"\/g,"`\$1`"\)/);
  assert.match(html, /For PostgreSQL, run dataflow-bi-model-postgresql\.sql; for MySQL, run dataflow-bi-model-mysql\.sql/);
});

test("aggregation implementation supports independently reconcilable grouped and total calculations", () => {
  assert.match(html, /if\(op==="total_sum"\)[\s\S]*?var total=state\.rows\.reduce/);
  assert.match(html, /if\(\["group_sum","group_average","group_count","top_n"\]\.includes\(op\)\)[\s\S]*?groups\.forEach/);
  assert.match(html, /if\(\["total_count","total_average","total_min","total_max","total_distinct_count"\]\.includes\(op\)\)/);
  assert.match(html, /numericValue\(r\[metric\]\)/);
});


test("three-table model detects only exact one-to-many dimension relationships", () => {
  const modelStart = html.indexOf("function profileMultiSource");
  const modelEnd = html.indexOf("function analyseMultipleDatasets", modelStart);
  assert.ok(modelStart >= 0 && modelEnd > modelStart);
  vm.runInContext(html.slice(modelStart, modelEnd), context);
  context.modelSources = [
    { name: "Orders.csv", headers: ["OrderID", "CustomerID", "Region", "Amount"], rows: [
      { OrderID: 1, CustomerID: 1, Region: "North", Amount: 100 },
      { OrderID: 2, CustomerID: 2, Region: "South", Amount: 80 },
      { OrderID: 3, CustomerID: 1, Region: "North", Amount: 120 },
      { OrderID: 4, CustomerID: 3, Region: "West", Amount: 50 }
    ] },
    { name: "Customers.csv", headers: ["CustomerID", "CustomerName"], rows: [
      { CustomerID: 1, CustomerName: "A" }, { CustomerID: 2, CustomerName: "B" }, { CustomerID: 3, CustomerName: "C" }
    ] },
    { name: "Regions.csv", headers: ["Region", "Manager"], rows: [
      { Region: "North", Manager: "N" }, { Region: "South", Manager: "S" }, { Region: "West", Manager: "W" }
    ] }
  ];
  context.modelCommonColumns = [];
  const profiles = context.modelSources.map(context.profileMultiSource);
  const links = context.findModelRelationships(profiles);
  assert.equal(links.length, 2);
  assert.ok(links.some(x => x.leftColumn === "CustomerID" && x.rightColumn === "CustomerID" && x.cardinality === "many-to-one"));
  assert.ok(links.some(x => x.leftColumn === "Region" && x.rightColumn === "Region" && x.cardinality === "many-to-one"));
});

test("model detector refuses a dimension key with duplicates instead of inventing many-to-one", () => {
  const modelStart = html.indexOf("function profileMultiSource");
  const modelEnd = html.indexOf("function analyseMultipleDatasets", modelStart);
  vm.runInContext(html.slice(modelStart, modelEnd), context);
  context.modelSources = [
    { name: "Orders.csv", headers: ["CustomerID"], rows: [{ CustomerID: 1 }, { CustomerID: 2 }, { CustomerID: 3 }, { CustomerID: 1 }] },
    { name: "Customers.csv", headers: ["CustomerID"], rows: [{ CustomerID: 1 }, { CustomerID: 1 }, { CustomerID: 2 }, { CustomerID: 3 }] }
  ];
  context.modelCommonColumns = [];
  const profiles = context.modelSources.map(context.profileMultiSource);
  assert.equal(context.findModelRelationships(profiles).length, 0);
});

test("grouped and total aggregation independently reconcile missing-safe sales amounts", () => {
  const aggStart = html.indexOf("function buildAssistantTask");
  const aggEnd = html.indexOf("function runAssistantPlan", aggStart);
  assert.ok(aggStart >= 0 && aggEnd > aggStart);
  vm.runInContext(html.slice(aggStart, aggEnd), context);
  context.state = { headers: ["Region", "Amount"], rows: [
    { Region: "North", Amount: 100 }, { Region: "North", Amount: 220.5 },
    { Region: "South", Amount: 80 }, { Region: "West", Amount: 50 },
    { Region: "West", Amount: "N/A" }
  ] };
  const grouped = context.buildAssistantTask({ label: "Regional totals", operation: "group_sum", metricColumn: "Amount", groupBy: "Region" });
  const totals = Object.fromEntries(grouped.rows.map(row => [row.Region, row["Total Amount"]]));
  assert.equal(totals.North, 320.5);
  assert.equal(totals.South, 80);
  assert.equal(totals.West, 50);
  const total = context.buildAssistantTask({ label: "Grand total", operation: "total_sum", metricColumn: "Amount" });
  assert.equal(total.rows[0].Value, 450.5);
  assert.equal(Object.values(totals).reduce((sum, value) => sum + value, 0), total.rows[0].Value);
});


test("main ETL Excel import keeps the first worksheet active and stages remaining sheets for modelling", () => {
  assert.match(html, /Reading every populated worksheet/);
  assert.match(html, /readExcelAllSheets\(file\)\.then\(function\(sheets\)/);
  assert.match(html, /var primary=sheets\.shift\(\)/);
  assert.match(html, /acceptData\(primary,\{name:file\.name\+" · "\+primary\.sheetName,size:file\.size\}\)/);
  assert.match(html, /sheets\.forEach\(function\(sheet\)\{if\(addModelSource\(\{name:file\.name\+" · "\+sheet\.sheetName,rows:sheet\.rows,headers:sheet\.headers\}\)\)added\+\+\}\)/);
});


test("BI export SQL uses real newlines and includes per-table quality reports", () => {
  assert.match(html, /function buildModelQualityReport\(tables\)/);
  assert.match(html, /duplicateRowCount:duplicateRows/);
  assert.match(html, /missingCount:values\.length-present\.length/);
  assert.match(html, /uniquenessPercent:present\.length\?Number\(\(distinct\.size\/present\.length\*100\)\.toFixed\(2\)\):0/);
  assert.match(html, /var postgresSql=sql\.join\("\\n"\)/);
  assert.match(html, /dataflow-model-quality\.json/);
  assert.match(html, /dataflow-model-quality\.csv/);
  assert.match(html, /manifest\.quality=qualityReport/);
});


test("five- and ten-table models detect expected dimension-to-fact relationships", () => {
  const modelStart = html.indexOf("function profileMultiSource");
  const modelEnd = html.indexOf("function analyseMultipleDatasets", modelStart);
  vm.runInContext(html.slice(modelStart, modelEnd), context);
  for (const count of [5, 10]) {
    context.modelSources = [{ name: "Customers.csv", headers: ["CustomerID", "Name"], rows: Array.from({ length: 50 }, (_, i) => ({ CustomerID: i + 1, Name: "C" + (i + 1) })) }];
    for (let n = 1; n < count; n++) context.modelSources.push({ name: "Orders" + n + ".csv", headers: ["OrderID", "CustomerID", "Amount"], rows: Array.from({ length: 100 }, (_, i) => ({ OrderID: n * 1000 + i, CustomerID: (i % 50) + 1, Amount: i + 1 })) });
    context.modelCommonColumns = [];
    const profiles = context.modelSources.map(context.profileMultiSource);
    const links = context.findModelRelationships(profiles);
    assert.equal(links.length, count - 1, count + " tables should create one customer dimension link per fact table");
    assert.ok(links.every(link => link.cardinality === "one-to-many" && link.leftSource === "Customers.csv" && link.leftColumn === "CustomerID" && link.rightColumn === "CustomerID"));
    assert.ok(!links.some(link => link.leftColumn === "Amount" || link.rightColumn === "Amount"), "numeric measures must not become relationship keys");
  }
});

test("average, count and monthly aggregation reconcile independently", () => {
  const aggStart = html.indexOf("function buildAssistantTask");
  const aggEnd = html.indexOf("function runAssistantPlan", aggStart);
  vm.runInContext(html.slice(aggStart, aggEnd), context);
  context.state = { headers: ["Region", "Amount", "OrderDate"], rows: [
    { Region: "North", Amount: 100, OrderDate: "2026-01-05" },
    { Region: "North", Amount: 220, OrderDate: "2026-01-20" },
    { Region: "South", Amount: 80, OrderDate: "2026-02-02" },
    { Region: "South", Amount: "N/A", OrderDate: "2026-02-10" }
  ] };
  const average = context.buildAssistantTask({ label: "Average", operation: "group_average", metricColumn: "Amount", groupBy: "Region" });
  const avg = Object.fromEntries(average.rows.map(row => [row.Region, row["Average Amount"]]));
  assert.equal(avg.North, 160);
  assert.equal(avg.South, 80);
  const count = context.buildAssistantTask({ label: "Count", operation: "group_count", groupBy: "Region" });
  const counts = Object.fromEntries(count.rows.map(row => [row.Region, row["Record count"]]));
  assert.equal(counts.North, 2);
  assert.equal(counts.South, 2);
  const monthly = context.buildAssistantTask({ label: "Monthly", operation: "monthly_sum", metricColumn: "Amount", groupBy: "OrderDate" });
  const months = Object.fromEntries(monthly.rows.map(row => [row.Month, row["Total Amount"]]));
  assert.equal(months["2026-01"], 320);
  assert.equal(months["2026-02"], 80);
});


test("relationship detection ignores numeric measures even when their values overlap exactly", () => {
  const modelStart = html.indexOf("function profileMultiSource");
  const modelEnd = html.indexOf("function analyseMultipleDatasets", modelStart);
  vm.runInContext(html.slice(modelStart, modelEnd), context);
  context.modelSources = [
    { name: "SalesA.csv", headers: ["Amount"], rows: [{ Amount: 10 }, { Amount: 20 }, { Amount: 30 }] },
    { name: "SalesB.csv", headers: ["Amount"], rows: [{ Amount: 10 }, { Amount: 20 }, { Amount: 30 }] }
  ];
  context.modelCommonColumns = [];
  const profiles = context.modelSources.map(context.profileMultiSource);
  assert.equal(context.findModelRelationships(profiles).length, 0);
});


test("relationship coverage measures every child key against its unique parent", () => {
  const modelStart = html.indexOf("function profileMultiSource");
  const modelEnd = html.indexOf("function analyseMultipleDatasets", modelStart);
  vm.runInContext(html.slice(modelStart, modelEnd), context);
  context.modelSources = [
    { name: "Customers.csv", headers: ["CustomerID", "Name"], rows: [{ CustomerID: 1, Name: "A" }, { CustomerID: 2, Name: "B" }, { CustomerID: 3, Name: "C" }] },
    { name: "Orders.csv", headers: ["OrderID", "CustomerID"], rows: [{ OrderID: 1, CustomerID: 1 }, { OrderID: 2, CustomerID: 2 }, { OrderID: 3, CustomerID: 3 }, { OrderID: 4, CustomerID: 999 }] }
  ];
  context.modelCommonColumns = [];
  let profiles = context.modelSources.map(context.profileMultiSource);
  assert.equal(context.findModelRelationships(profiles).length, 0, "25% orphan child keys must block the relationship");
  context.modelSources[1].rows.pop();
  context.modelSources[1].rows.push({ OrderID: 4, CustomerID: 1 });
  profiles = context.modelSources.map(context.profileMultiSource);
  const links = context.findModelRelationships(profiles);
  assert.equal(links.length, 1);
  assert.equal(links[0].coverage, 100);
  assert.equal(links[0].cardinality, "one-to-many");
});


test("E2E lab verifies exact expected relationships and unchanged source rows", () => {
  const lab = fs.readFileSync(new URL("../dataflow-e2e-test.html", import.meta.url), "utf8");
  assert.match(lab, /originalSalesSnapshot=JSON\.stringify\(sources\[0\]\.rows\)/);
  assert.match(lab, /e2e-sales\.csv\.CustomerID ↔ e2e-customers\.csv\.CustomerID/);
  assert.match(lab, /e2e-sales\.csv\.Region ↔ e2e-regions\.csv\.Region/);
  assert.match(lab, /relationshipCount===2/);
  assert.match(lab, /JSON\.stringify\(sources\[0\]\.rows\)===originalSalesSnapshot/);
});


test("BI ZIP writer creates a valid multi-entry ZIP archive at runtime", async () => {
  const zipStart = html.indexOf("function modelZip(files)");
  const zipEnd = html.indexOf("function buildModelQualityReport", zipStart);
  assert.ok(zipStart >= 0 && zipEnd > zipStart);
  const zipContext = { TextEncoder, Uint8Array, Blob };
  vm.createContext(zipContext);
  vm.runInContext(html.slice(zipStart, zipEnd), zipContext);
  const blob = zipContext.modelZip([
    { name: "tables/Sales.csv", content: "OrderID,Amount\n1,25.50" },
    { name: "dataflow-bi-model-postgresql.sql", content: "CREATE TABLE Sales (OrderID BIGINT);" },
    { name: "dataflow-model-quality.json", content: '{"totalRows":1}' }
  ]);
  assert.equal(blob.type, "application/zip");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.deepEqual(Array.from(bytes.slice(0, 4)), [0x50, 0x4b, 0x03, 0x04]);
  const archiveText = new TextDecoder().decode(bytes);
  const countSignature = (signature) => archiveText.split("PK" + String.fromCharCode(...signature)).length - 1;
  assert.equal(countSignature([0x03, 0x04]), 3);
  assert.equal(countSignature([0x01, 0x02]), 3);
  assert.ok(archiveText.includes("tables/Sales.csv"));
  assert.ok(archiveText.includes("dataflow-bi-model-postgresql.sql"));
  assert.ok(archiveText.includes("dataflow-model-quality.json"));
  assert.ok(archiveText.includes("PK" + String.fromCharCode(0x05, 0x06)));
});

test("BI platform exports provide a Tableau packaged workbook and clearly label Power BI as a Desktop handoff", () => {
  assert.match(html, /function imBuildTableauWorkbook\(profiles,relations\)/);
  assert.match(html, /function imExportTableauWorkbook\(profiles,relations\)/);
  assert.match(html, /dataflow-tableau-workbook\.twbx/);
  assert.match(html, /DataFlow-Tableau\.twb/);
  assert.match(html, /function imExportPowerBIKit\(profiles,relations\)/);
  assert.match(html, /dataflow-powerbi-desktop-handoff\.zip/);
  assert.match(html, /nativePbixGenerated:false/);
  assert.match(html, /This ZIP is not a native \.pbix file/);
  assert.ok(html.includes("Export Tableau workbook (.twbx)"));
  assert.match(html, /Export Power BI Desktop handoff/);
  assert.match(html, /starter-measures\.dax/);
  assert.match(html, /analysis-dictionary\.csv/);
  assert.match(html, /suggestedCrossFilterDirection:"Single"/);
  assert.match(html, /tableau-relationship-map\.csv/);
  assert.match(html, /tableau-data-dictionary\.csv/);
  assert.match(html, /requiresReview/);
  assert.ok(html.includes("How to use this model in Power BI, Tableau or a database"));
  assert.ok(html.includes("relationships.csv"));
  assert.ok(html.includes("save as a native .pbix"));
  assert.ok(html.includes("DataFlow-Tableau-model.json"));
  assert.match(html, /No Power BI PBIX or Tableau workbook is generated/);
});


test("Data Aggregation supports a separate browser-local CSV, Excel or JSON file import without adding it to modelling", () => {
  assert.ok(html.includes('id="aggregationDirectFile"'));
  assert.ok(html.includes('accept=".csv,.json,.xlsx,.xls"'));
  assert.match(html, /function useModelSourceForAggregation\(index\)\{var source=index==="direct-file"\?aggregationImportedSource:modelSources\[index\]/);
  assert.match(html, /readExcelAllSheets\(file\)/);
  assert.match(html, /normalizeJSONRecords\(JSON\.parse\(raw\)\)/);
  assert.match(html, /rowsFromMatrix\(parseCSV\(raw/);
  assert.match(html, /Other workflow datasets were preserved/);
  assert.match(html, /The imported file is used only for aggregation/);
});


test("Direct aggregation import restores the active Data Import state when leaving aggregation", () => {
  assert.match(html, /var aggregationImportedSource=null,aggregationReturnState=null/);
  assert.match(html, /if\(index==="direct-file"&&!aggregationReturnState\)aggregationReturnState=clone\(state\)/);
  assert.match(html, /if\(id!=="aggregation"&&aggregationReturnState\)\{Object\.keys\(state\)\.forEach/);
  assert.match(html, /aggregationReturnState=null;updateAll\(\)/);
});


test("Advanced cleaning button applies safe automatic fixes instead of only showing a plan", () => {
  assert.ok(html.includes('id="autoScanBtn">Run automatic cleaning</button>'));
  assert.match(html, /\$\("autoScanBtn"\)\.addEventListener\("click",function\(\)\{if\(!requireData\(\)\)return;applyAutoClean\(\);renderAutoCleanPlan\(\);/);
  assert.match(html, /function applyAutoClean\(\)/);
});


test("Cleaning workspace displays a searchable paginated live dataset grid", () => {
  assert.ok(html.includes('id="cleaningDataPreview"'));
  assert.ok(html.includes('id="cleanGridTable"'));
  assert.match(html, /function renderCleaningGrid\(\)/);
  assert.match(html, /renderCleaningSummary\(\);renderCleaningGrid\(\);/);
  assert.match(html, /cleanGridSearch/);
});



test("advanced automatic cleaning applies safe fixes without an unnecessary confirmation dialog", () => {
  assert.ok(html.includes('state.rows=rows;commit("Advanced automatic cleaning & transformation"'));
  assert.ok(!html.includes('confirm("Apply this advanced cleaning and transformation plan?'));
  assert.ok(html.includes("Safe fixes are applied automatically. You only need to answer when DataFlow cannot safely decide."));
});

test("default upload preserves the original values until a cleaning mode is chosen", () => {
  assert.match(html, /var launchCleaning=selectedPrepMode==="cleaning";var auto=\(selectedPrepMode==="basic"\|\|selectedPrepMode==="advanced"\)\?runDefaultAutoPreparation\(\):\{trimmed:0,markers:0,numericColumns:0,booleanColumns:0,emptyRows:0,duplicates:0\}/);
  assert.match(html, /go\(launchCleaning\?"automatedWorkspace":selectedPrepMode==="manualBasic"\?"clean":selectedPrepMode==="manualAdvanced"\?"transform":selectedPrepMode==="basic"\?"basic":selectedPrepMode==="advanced"\?"clean":"data"\)/);
  assert.ok(html.includes("function runBasicPreparationNow()"));
  assert.ok(html.includes("function runDefaultAutoPreparation()"));
  assert.ok(html.includes("function applyAutoClean()"));
});

test("upload preview runs local EDA only on request and offers a single cleaning handoff", () => {
  assert.ok(html.includes('id="uploadEDA"'));
  assert.match(html, /function renderUploadEDA\(\)/);
  assert.ok(html.includes('id="edaColumns"'));
  assert.ok(html.includes('id="edaPreview"'));
  assert.ok(html.includes('id="edaRoleSummary"'));
  assert.ok(html.includes('id="edaNumericStats"'));
  assert.ok(html.includes('id="edaCategoryStats"'));
  assert.ok(html.includes('id="edaDateStats"'));
  assert.ok(html.includes('Suggested role'));
  assert.ok(html.includes('Std. deviation'));
  assert.ok(html.includes('Most frequent'));
  assert.ok(html.includes('id="scanDataBtn"'));
  assert.ok(html.includes('id="scanDataStatus"'));
  assert.ok(html.includes('id="edaContinueBtn"'));
  assert.ok(!html.includes('id="edaBasicBtn"'));
  assert.ok(!html.includes('id="edaAdvancedBtn"'));
  assert.ok(!html.includes('id="edaManualBtn"'));
  assert.ok(html.includes('id="edaModelBtn"'));
  assert.match(html, /if\(!state\.headers\.length\|\|!dataScanRequested\)\{panel\.style\.display="none";return\}/);
  assert.match(html, /dataScanRequested=true;renderUploadEDA\(\)/);
  assert.ok(html.indexOf('id="uploadPanel"') < html.indexOf('id="sqlWorkspacePanel"'));
  assert.ok(html.indexOf('id="sqlWorkspacePanel"') < html.indexOf('id="tableArea"'));
  assert.ok(html.indexOf('id="tableArea"') < html.indexOf('id="uploadEDA"'));
  assert.match(html, /updateAll\(\);renderUploadEDA\(\)/);
});

test("manual column treatment scan offers explicit keep and apply choices without silent edits", () => {
  assert.ok(html.includes('id="manualTreatmentPanel"'));
  assert.match(html, /function scanManualTreatments\(\)/);
  assert.match(html, /\["keep","Keep as is"\]/);
  assert.match(html, /function applyManualTreatment\(issue,method,replacement\)/);
  assert.match(html, /commit\("Manual treatment · "\+col/);
  assert.ok(html.includes('id="scanTreatmentsBtn"'));
});

test("aggregation results can be downloaded as JSON, CSV and Excel", () => {
  assert.ok(html.includes("Download aggregation results (JSON)"));
  assert.ok(html.includes("Download aggregation results (CSV)"));
  assert.ok(html.includes("Download aggregation results (Excel)"));
});

test("cleaning and transformation opens three focused method workspaces", () => {
  const workspace = html.slice(html.indexOf('<section class="view" id="cleaning">'), html.indexOf('<section class="view" id="manualChooser">'));
  assert.match(workspace, /data-cleaning-mode="basic"/);
  assert.match(workspace, /data-cleaning-mode="advanced"/);
  assert.match(workspace, /data-goto="manualChooser"/);
  const manual = html.slice(html.indexOf('<section class="view" id="manualChooser">'), html.indexOf('<section class="view" id="basic">'));
  assert.match(manual, /data-goto="clean"/);
  assert.match(manual, /data-goto="transform"/);
  assert.match(html.slice(html.indexOf('<section class="view" id="clean">'), html.indexOf('<section class="view" id="transform">')), /data-upload-mode="manualBasic"/);
  assert.match(html.slice(html.indexOf('<section class="view" id="transform">')), /data-upload-mode="manualAdvanced"/);

  assert.match(html, /view\.workspace-modal/);
  assert.match(html, /function go\(id\).*workspaceIds/);
  const automated = html.slice(html.indexOf('<section class="view" id="automatedWorkspace">'), html.indexOf('<section class="view" id="manualChooser">'));
  assert.match(automated, /id="cleaningUploadBtn"/);
  assert.match(automated, /id="cleaningAiRun"/);
  assert.match(automated, /id="unifiedCleaningGrid"/);
  assert.match(automated, /id="cleaningBeforeAfter"/);
  assert.match(automated, /id="cleaningBeforeTable"/);
  assert.match(automated, /id="cleaningAfterTable"/);
  assert.match(html, /function renderCleaningBeforeAfter\(\)/);
  assert.match(automated, /data-export="csv"/);
  assert.match(automated, /data-export="xlsx"/);
  assert.match(automated, /data-export="json"/);
  assert.match(html, /go\(launchCleaning\?"automatedWorkspace"/);
  assert.match(html, /async function runAutomatedCleaningAI/);
  assert.match(html, /AI receives column names, inferred types and aggregate quality statistics—not your dataset rows or cell values/);
});
test("Power Query-style cleaning grid supports reversible cell edits", () => {
  assert.match(html, /td\.contentEditable="true"/);
  assert.match(html, /commit\("Edit cell · "\+column/);
});
test("missing-value manual choices support leave blank, median, mode and custom replacement", () => {
  assert.match(html, /fill_missing_value/);
  assert.match(html, /fill_missing_median/);
  assert.match(html, /fill_missing_mode/);
  assert.match(html, /Leave blank \(recommended default\)/);
});
test("automated AI cleaning uses profile metadata and retains review-first safeguards", () => {
  assert.match(html, /assistantQualityProfile\(\)/);
  assert.match(html, /assistantSchema\(\)/);
  assert.match(html, /stage:"cleaning"/);
  assert.match(html, /Do not impute missing values unless the user explicitly asks/);
  assert.match(worker, /profile completeness, validity, consistency, uniqueness and type consistency/);
  assert.match(worker, /never impute without explicit user direction/);
});

test("AI missing-value imputation is opt-in and restricted to safe column types", () => {
  assert.match(html, /fill_missing_median/);
  assert.match(html, /fill_missing_mode/);
  assert.match(html, /Median filling is not suitable for the identifier or non-numeric column/);
  assert.match(html, /too varied for a safe mode fill/);
  assert.match(worker, /fill_missing_median/);
  assert.match(worker, /fill_missing_mode/);
  assert.match(worker, /Never fill missing values by default/);
  assert.match(worker, /plan.questions.length && plan.tasks.length/);
});
