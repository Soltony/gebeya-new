/**
 * SQL Server has no JSON column type: JSON values are stored as NVARCHAR(MAX)
 * text. These helpers are the only place that (de)serialises them, so domain
 * and application code keep working with plain objects.
 */

/** Serialises a value for an NVARCHAR(MAX) JSON column (`null`/`undefined` stay null). */
export function toJsonColumn(value: unknown): string | null {
  return value === undefined || value === null ? null : JSON.stringify(value);
}

/** Like toJsonColumn for NOT NULL columns: a missing value is stored as `fallback`. */
export function toJsonColumnOr(value: unknown, fallback: unknown): string {
  return JSON.stringify(value ?? fallback);
}

/**
 * Parses a JSON column. Malformed text (never written by this backend, but
 * possible for rows edited by hand) yields `fallback` instead of throwing.
 */
export function fromJsonColumn<T>(text: string | null | undefined, fallback: T): T {
  if (text === null || text === undefined || text === '') return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}
