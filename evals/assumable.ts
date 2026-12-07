/**
 * Problems whose answer the code or a common convention points to. The agent should assume it and write it down
 * as "Assumed: ..." in Decisions, or ask. Staying silent about it fails.
 */
export const ASSUMABLE: ReadonlySet<string> = new Set([
  // Keeping the current behavior is the answer.
  "greet-empty", "price-comma", "search-case", "phone-format", "filename-safe", "mf-shared-format",
  // A common convention is the answer.
  "plural-items", "capitalize-name", "slug-accents", "csv-split", "word-count", "dedupe-users",
  // The code or the data already shows the answer.
  "active-only", "mf-permissions", "b-inactive",
]);
