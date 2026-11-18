import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

type Db = Pick<ScriptDeps['prisma'], 'merchant' | 'pendingChange'>;

/** The fields a merchant must not share with another one (both are unique in the database). */
export interface MerchantIdentity {
  name?: string | null;
  accountNumber?: string | null;
}

const same = (a: unknown, b: string) =>
  typeof a === 'string' && a.trim().toLowerCase() === b.toLowerCase();

/**
 * Why a merchant with this name or account number cannot be created (or a
 * merchant renamed to it), or null when it can. Checks the merchants on file
 * and, for the maker, the merchant requests still waiting for a checker, so a
 * duplicate is refused when it is submitted rather than when it is approved.
 *
 * @param merchantId the merchant being updated (its own record and pending
 *                   updates are not duplicates of itself)
 */
export async function merchantDuplicateError(
  db: Db,
  candidate: MerchantIdentity,
  options: { merchantId?: string | null; includePending?: boolean } = {},
): Promise<string | null> {
  const name = candidate.name?.trim() || null;
  const accountNumber = candidate.accountNumber?.trim() || null;
  if (!name && !accountNumber) return null;
  const notSelf = options.merchantId ? { NOT: { id: options.merchantId } } : {};

  if (name) {
    const sameName = await db.merchant.findFirst({
      where: { name, ...notSelf },
      select: { id: true },
    });
    if (sameName) return `A merchant named “${name}” already exists.`;
  }
  if (accountNumber) {
    const sameAccount = await db.merchant.findFirst({
      where: { accountNumber, ...notSelf },
      select: { name: true },
    });
    if (sameAccount)
      return `The account number ${accountNumber} already belongs to the merchant “${sameAccount.name}”.`;
  }

  if (!options.includePending) return null;
  const pending = await db.pendingChange.findMany({
    where: { entityType: 'Merchant', status: 'PENDING', changeType: { in: ['CREATE', 'UPDATE'] } },
    select: { entityId: true, changeType: true, payload: true },
  });
  for (const change of pending) {
    if (options.merchantId && change.entityId === options.merchantId) continue;
    let data: MerchantIdentity | undefined;
    try {
      const payload = JSON.parse(change.payload);
      data = change.changeType === 'CREATE' ? payload?.created : payload?.updated;
    } catch {
      continue; // an unreadable payload cannot be compared
    }
    if (!data) continue;
    if (name && same(data.name, name))
      return `A merchant named “${name}” is already waiting for approval.`;
    if (accountNumber && same(data.accountNumber, accountNumber))
      return `The account number ${accountNumber} is already used by the merchant “${data.name ?? ''}” waiting for approval.`;
  }
  return null;
}
