type Cell = string | number | null;

export function quoteCsvText(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

export function isSpreadsheetFormula(value: string): boolean {
  return /^\s*[=+@-]|^[\t\r\n]/.test(value);
}

function csvCell(value: Cell): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  return quoteCsvText(isSpreadsheetFormula(value) ? `'${value}` : value);
}

/** UTF-8 BOM for Excel, with quoted cells and standard CSV line endings. */
export function encodeCsv(rows: readonly (readonly Cell[])[]): string {
  return "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
}
