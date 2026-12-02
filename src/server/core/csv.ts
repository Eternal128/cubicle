// Turns rows into CSV text (RFC 4180). Pure, so it is unit-tested and could
// run in the browser. Writing the file is the caller's job.

export type CsvCell = string | number | boolean | null | undefined;

/**
 * One CSV document: a header line, then one line per row, each ending in
 * CRLF as RFC 4180 says. A cell with a comma, a double quote or a line break
 * is wrapped in double quotes, with each quote inside doubled.
 */
export function toCsv(header: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  return [header, ...rows].map((row) => `${row.map(csvCell).join(",")}\r\n`).join("");
}

/**
 * Text that starts with =, +, -, @, a tab or a carriage return is a formula
 * to Excel and similar apps. Task titles and findings are written by agents,
 * which can be steered by text in the repo, so such text gets a leading
 * apostrophe: the app shows it as text and never runs it. Numbers are left
 * alone.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  let text = typeof value === "string" ? value : String(value);
  if (typeof value === "string" && FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
