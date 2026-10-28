/** One worksheet row: 1-based row number and cell values (index 0 = column A). */
export interface SheetRow {
  rowNumber: number;
  /** Raw cell values (string, number, Date, rich objects…), as the workbook stores them. */
  cells: unknown[];
  /** Each cell's number format ("0000000000", "General", …), aligned with `cells`. */
  numFmts?: Array<string | undefined>;
}

export interface SheetData {
  name: string;
  /** The worksheet's column count; every row has exactly this many cells. */
  columnCount: number;
  rows: SheetRow[];
}

/** Reads uploaded Excel workbooks (xlsx) and writes simple ones. */
export interface SpreadsheetReader {
  /** First worksheet, or null when the workbook has none. */
  readFirstSheet(content: Buffer): Promise<SheetData | null>;
}
export const SPREADSHEET_READER = Symbol('SpreadsheetReader');

/** Gebeya read cells with `cell.value?.toString()`; this keeps that exact text. */
export function cellText(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- the original read cells with toString()
  return String(value);
}
