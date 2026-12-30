# DataFlow Studio — Industry-Oriented Specification

**Status:** Product specification and phased implementation roadmap  
**Scope:** Existing DataFlow popup/workspace in this portfolio. Preserve the current portfolio design and entry button. This document describes target capabilities; it does not claim they are already implemented.

## 1. Product goal and principles

Build a trustworthy data-preparation workspace that helps users profile, diagnose, clean, transform, validate and export datasets.

- Preserve the uploaded source as immutable raw data; perform operations on a working copy.
- Never silently change or delete data. Explain, preview and confirm potentially destructive actions.
- Explain assumptions, affected rows/cells, invalid values and before/after results.
- Record operation parameters and outcomes for traceability.
- Treat quality scores as indicative profile measures, not proof of accuracy or certification.
- Keep browser-local processing as the default. Any future server processing requires explicit consent and a clear privacy/security design.
- Keep the interface responsive, accessible and understandable to learners.

## 2. Workspace structure

Keep the existing six navigation areas:

| Area | Purpose | Target capabilities |
|---|---|---|
| Overview | Understand project state | Dataset summary, quality snapshot, recent operations, next step |
| My data | Import and inspect | CSV, XLSX/XLS, JSON; preview, search, schema and column profile |
| Clean data | Resolve defects | Missing values, duplicates, inconsistent labels, invalid values, whitespace and outliers |
| Transform | Shape data | Rename, cast, derive, split/merge, filter, sort, aggregate, pivot/unpivot, joins and append |
| Data quality | Run checks | Completeness, uniqueness, validity, consistency, integrity, timeliness and custom rules |
| History & export | Deliver results | Operation log, undo/redo, clean output, quality report and future pipeline export |

## 3. Data-quality dimensions and treatments

Use these as a practical framework, not as a universal fixed scorecard.

| Dimension | Typical defect | Detection | Possible treatment |
|---|---|---|---|
| Completeness | Null, empty, whitespace-only, missing field | Null/blank profile and required-field rules | Retain null, justified imputation, missing indicator, or documented exclusion |
| Uniqueness | Repeated rows or business keys | Exact-row and selected-key duplicate checks | Review candidates; apply an explicit survivor policy |
| Validity | Wrong type, format, range or allowed value | Schema, parse, regex, range and enum checks | Convert valid values; flag or quarantine invalid values |
| Accuracy | Value conflicts with trusted reality/source | Trusted-reference comparison and domain review | Correct only from a trusted source; otherwise flag for review |
| Consistency | Conflicting representations | Controlled vocabularies and cross-field checks | Apply approved mapping rules and precedence |
| Integrity | Broken relationships or missing parent keys | Primary/foreign-key and referential checks | Repair from trusted keys, quarantine or document exception |
| Timeliness | Stale or late data | Freshness and expected-arrival rules | Refresh or flag stale records |
| Interpretability | Ambiguous units, codes or definitions | Metadata/data-dictionary review | Add definitions, units, labels and provenance |

### Missing values

- Distinguish true nulls, empty strings, whitespace, sentinel tokens (e.g. N/A, -, 9999) and failed parses.
- Assess whether the field is required and whether absence has meaning.
- Numeric: median may suit skewed distributions; mean only when assumptions are reasonable.
- Categorical: mode only when defensible; otherwise retain null or use a semantic category such as Unknown.
- Time series: forward-fill, backward-fill or interpolation only when ordering and domain meaning justify it.
- Consider a missingness indicator where absence may be informative.
- Drop rows/columns only with a documented reason, threshold and impact preview. Never make deletion the default.
- Report before/after missing counts and affected columns.

### Duplicates

- Support exact full-row duplicates and duplicates on selected key columns.
- Treat fuzzy matching as an advanced, human-reviewed feature with candidate pairs and confidence.
- Equal names do not prove two records represent the same entity.
- Require a survivor policy for non-identical records (e.g. newest timestamp, most complete row, trusted source priority).
- Report retained, removed, merged and unresolved counts separately.

### Outliers

- Offer IQR, z-score, modified z-score/MAD, percentile and domain-threshold detection.
- Do not automatically delete outliers; rare values may be valid.
- Offer flag, review, cap/winsorize, exclude or leave unchanged as explicit choices.
- Show method, threshold, affected rows and before/after distribution summary.

### Standardization and parsing

- Text: trim, normalize repeated whitespace, case conversion, Unicode normalization where appropriate, approved label mappings.
- Dates: require explicit format/locale/timezone; surface ambiguous dates instead of guessing.
- Numbers: handle decimal/thousands separators and currency symbols; report failed parses.
- Units/currency: convert only when source and target units are explicit; record conversion assumptions.
- Identifiers: preserve leading zeros; do not automatically convert IDs, phone numbers or postal codes to numbers.
- Categories: use controlled vocabularies and show unmapped values.

## 4. Transformation catalogue

**Foundational:** rename/reorder/select/remove columns; safe type conversion; split/merge; filter; sort; calculated columns; replace values; group and aggregate (count, sum, mean, median, min, max, distinct count).

**Integration and reshaping:** append/union with schema alignment; inner/left/right/full joins; pivot/unpivot; nested JSON flattening. Joins must report unmatched rows, duplicate keys and unexpected row multiplication.

**Analysis preparation:** min-max normalization, z-score standardization, robust scaling, one-hot/ordinal encoding, binning, date-part extraction and feature engineering. Keep these as advanced explicit operations; do not apply automatically to ordinary business data.

## 5. Quality rules engine

Initial user-defined checks should include:
- Required / not-null
- Unique column or composite key
- Allowed values
- Data type and parseability
- Numeric/date range
- Regex/pattern and min/max length
- Referential integrity
- Cross-column conditions
- Freshness/recency
- Row-count and schema expectations

Each rule needs a name, scope, severity (error/warning/info), parameters, pass/fail counts, sample failures and optional business explanation. A reusable JSON rule-set can follow in a later phase.

## 6. Recommended user journey

1. Import: detect format; identify workbook sheet, CSV delimiter/encoding and schema.
2. Profile: row/column counts, missingness, distinct values, inferred types, distributions and duplicate candidates.
3. Diagnose: run built-in checks and group issues by severity and field.
4. Plan: recommend treatments with rationale, assumptions and risk; user chooses.
5. Preview: show before/after samples and exact affected counts.
6. Apply: operate on working copy and record the operation.
7. Validate: rerun checks and compare results; highlight regressions.
8. Approve/export: output dataset, quality report and eventually a replayable pipeline.

## 7. Lineage and history model

Each operation should record a stable ID, sequence, operation name/category, target columns or keys, parameters, timestamp, rows/cells examined/changed/rejected/removed, before/after dimensions, validation results, warnings and reversibility. Undo/redo must restore both data and schema. Future saved pipelines should serialize operations and parameters, not sensitive raw data by default.

## 8. Export requirements

- Prepared dataset: CSV, XLSX and JSON.
- Quality report: dataset metadata, dimension/rule results, issue counts, treatments, unresolved exceptions and final status.
- Operation log: human-readable CSV/JSON.
- Pipeline definition: versioned JSON in a later phase.
- Distinguish source, prepared output and quarantined/rejected records.
- Warn when a format cannot preserve types, formulas, multiple sheets or nested structures.

## 9. Phased implementation roadmap

### Phase 1 — Trustworthy cleaning and profiling (highest priority)

- Separate immutable raw data and working dataset; add reset-to-source.
- Improve per-column profiling: type inference, null/blank/sentinel counts, distinct count and basic distributions.
- Add missing-value choices: keep null, constant, mean, median, mode and missing indicator, with preview.
- Add exact and selected-key duplicate detection with review before removal.
- Add trim, whitespace normalization, case and approved value mapping.
- Add type conversion with invalid-value report and safe identifier handling.
- Add outlier detection/flagging before treatment.
- Replace simplistic validity heuristics with transparent rule-based checks.
- Add before/after comparison, impact counts, operation parameters and reset.
- Add custom required, unique, allowed-value and range rules.

**Acceptance criteria:** raw source never changes; destructive actions preview and require confirmation; failed conversions are visible; undo/redo restores rows and columns; checks can be rerun and compared.

### Phase 2 — Transformation and integration

- Add calculated columns and safe expression support.
- Add split/merge, filter builder, group/aggregate and date/text transforms.
- Add append and joins with cardinality and unmatched-row diagnostics.
- Add pivot/unpivot and nested JSON flattening.
- Add schema alignment and explicit type policies.

**Acceptance criteria:** joins report matched/unmatched rows and row multiplication; parameters are logged; ambiguous or unsupported operations fail without corrupting working data.

### Phase 3 — Reproducibility and operational maturity

- Save/load reusable pipelines.
- Export rule sets, quality reports and operation logs.
- Add persistent history only with a defined storage/privacy model.
- Add large-file processing (Web Workers, streaming or optional server processing).
- Consider cloud processing only after consent, authentication, authorization, retention and deletion are designed.
- Add automated tests, sample datasets, performance budgets and accessibility checks.

**Acceptance criteria:** pipelines replay against compatible schemas with preview; schema drift is detected; provenance is inspectable; large jobs show progress/cancellation; privacy disclosures match actual data flow.

## 10. Verified current baseline and gaps

The current dataflow.html implementation already includes:
- CSV, JSON, XLSX and XLS import; browser-local processing; 25 MB limit.
- Data preview, search and basic column summary.
- Basic completeness, uniqueness and format-signal indicators.
- Trim, exact full-row deduplication, title case, constant fill for one selected column and removal of rows with blanks.
- Rename, numeric conversion and sort.
- Session undo/redo, operation history, CSV/XLSX/JSON export and a text quality report.

Gaps before calling this industry-grade:
- No advanced missingness strategies, selected-key duplicate review, fuzzy matching, outlier analysis or controlled mappings.
- Type inference and validity score are heuristic, not authoritative.
- No custom rules engine, quarantine, joins, append, pivot/unpivot or saved pipelines.
- History is session-only; no persistent lineage or pipeline replay.
- Excel parsing may need a network connection on first use.
- The combined score is indicative only and is not an industry certification or proof of accuracy.

## 11. Non-functional requirements and definition of done

Test correctness for parsing, null semantics, conversions, deduplication, joins and undo/redo. Test source immutability, no partial mutation on failure and export round-trips. Profile large files without freezing the UI; use workers/chunking where justified. Validate file type/size and never execute imported formulas or arbitrary expressions. Ensure keyboard access, focus, labels, contrast and accessible status messages.

An operation is ready only when assumptions are documented, impact is previewed, raw data is untouched, invalid values are reported, parameters/counts/timestamp are logged, undo is supported or limitations are stated, edge cases are tested, and quality/export update correctly.

## 12. Reference framework

Use these as guidance, not as claims of certification or formal compliance:
- ISO 8000 — data quality vocabulary and management concepts.
- ISO/IEC 25012 and ISO/IEC 25024 — data quality model and measurement concepts.
- DAMA-DMBOK — data management and data quality governance.
- Great Expectations and AWS Glue Data Quality — declarative expectations and monitoring patterns.
- pandas and scikit-learn documentation — missing-data handling and statistical preprocessing.

Standards provide models and measurement guidance; they do not determine the correct treatment for every dataset.
