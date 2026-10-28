/* Moved from Loan/src/lib/customer-data-api.ts (Credit_scoring branch): the stored-payload helpers, unchanged. */

// ---------------------------------------------------------------------------
// Stored customer-info payload: { source, accountNumber, fetchedAt, odsFetchedAt?, detail, ...extras }
// `extras` are fields this project adds itself, such as the borrower's TINNo and the
// statementFigures computed from the account's statement (see statement-figures.ts).
// ---------------------------------------------------------------------------

const PAYLOAD_KEYS = new Set(['source', 'accountNumber', 'fetchedAt', 'odsFetchedAt', 'detail']);

export function parseStoredPayload(json: string | null | undefined): Record<string, any> | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** The bank account a stored payload describes. */
export function storedAccountNumber(payload: Record<string, any> | null | undefined): string | null {
  if (!payload) return null;
  const detail = payload.detail && typeof payload.detail === 'object' ? payload.detail : payload;
  const value =
    payload.accountNumber ?? detail.AccountNumber ?? detail.accountNumber ?? detail.account_number ?? null;
  return value != null && String(value).trim() !== '' ? String(value).trim() : null;
}

/** True when the payload was fetched less than `maxAgeMs` ago. */
export function isFetchedWithin(payload: Record<string, any> | null | undefined, maxAgeMs: number, now = Date.now()) {
  const fetchedAt = Date.parse(String(payload?.fetchedAt ?? ''));
  return Number.isFinite(fetchedAt) && now - fetchedAt < maxAgeMs;
}

/**
 * The payload to store after a fresh customer-info fetch.
 *
 * - Extras this project added (e.g. TINNo) are carried over from every stored copy, except
 *   statementFigures, which are kept only when they describe the same account.
 * - Bank fields the fresh response lacks (e.g. Branchcode, which the data API does not return yet)
 *   are kept from stored copies of the SAME account only; a different account's fields are dropped.
 * - Fresh values win on conflict, including fresh nulls.
 *
 * @param storedCopies parsed stored payloads, oldest first (later copies win).
 */
export function buildCustomerInfoPayload(
  storedCopies: Array<Record<string, any> | null>,
  fresh: {
    accountNumber: string;
    detail: Record<string, any> | null;
    fetchedAt: string;
    source: string;
    odsFetchedAt?: string | null;
  }
): Record<string, any> {
  const extras: Record<string, any> = {};
  let keptDetail: Record<string, any> = {};

  for (const copy of storedCopies) {
    if (!copy) continue;
    for (const [key, value] of Object.entries(copy)) {
      if (!PAYLOAD_KEYS.has(key)) extras[key] = value;
    }
    if (
      storedAccountNumber(copy) === fresh.accountNumber &&
      copy.detail &&
      typeof copy.detail === 'object' &&
      !Array.isArray(copy.detail)
    ) {
      keptDetail = { ...keptDetail, ...copy.detail };
    }
  }
  if (String(extras.statementFigures?.accountNumber ?? '') !== fresh.accountNumber) {
    delete extras.statementFigures;
  }

  return {
    ...extras,
    source: fresh.source,
    accountNumber: fresh.accountNumber,
    fetchedAt: fresh.fetchedAt,
    ...(fresh.odsFetchedAt ? { odsFetchedAt: fresh.odsFetchedAt } : {}),
    detail: { ...keptDetail, ...(fresh.detail ?? {}) },
  };
}
