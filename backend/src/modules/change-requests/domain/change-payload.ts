/* Payloads are free-form JSON. */
/**
 * PendingChange payload rules, moved unchanged from the original approval pages
 * and gebeya/src/app/api/settings/pending-changes. Pure functions.
 */
import { directPaymentMethodLabel } from '#modules/repayments/domain/direct-payment-status.js';

/** Entity types listed on each approval screen. */
export const REVERSAL_ENTITY_TYPES = [
  'DisbursementReversal',
  'DisbursementCancel',
  'LoanReversal',
  'LoanCancel',
] as const;
export const PAYMENT_ENTITY_TYPES = ['PendingPaymentResolve', 'DirectPaymentResolve'] as const;
export const MERCHANT_ENTITY_TYPES = [
  'Merchant',
  'MerchantItem',
  'MerchantDiscountRule',
  'MerchantLocation',
  // Merchant self-registration (modules/merchant-onboarding).
  'MerchantApplication',
  'MerchantRegistrationPolicy',
] as const;
/** The general approvals screen shows everything except the three dedicated screens' types. */
export const GENERAL_EXCLUDED_ENTITY_TYPES: readonly string[] = [
  ...REVERSAL_ENTITY_TYPES,
  ...MERCHANT_ENTITY_TYPES,
  ...PAYMENT_ENTITY_TYPES,
];

/**
 * The checker module of the screen that lists a change: deciding it takes that
 * module's update flag (holding another queue's flag is not enough).
 */
export function checkerModuleFor(entityType: string): string {
  if ((REVERSAL_ENTITY_TYPES as readonly string[]).includes(entityType)) return 'reversal-approval';
  if ((PAYMENT_ENTITY_TYPES as readonly string[]).includes(entityType)) return 'payment-approvals';
  if ((MERCHANT_ENTITY_TYPES as readonly string[]).includes(entityType)) return 'merchants-approvals';
  return 'approvals';
}
/** Uploads keep their file content (the checker downloads the file). */
const UPLOAD_ENTITY_TYPES = ['EligibilityList', 'DataProvisioningUpload'];

/**
 * The file of a submitted upload: `created.fileContent` (base64) and its name.
 * Null for other entity types and for uploads whose file is already stored.
 */
export function uploadFileOf(
  entityType: string,
  payloadStr: string,
): { fileName: string; base64: string } | null {
  if (!UPLOAD_ENTITY_TYPES.includes(entityType)) return null;
  const created = parse(payloadStr)?.created;
  if (!created || typeof created.fileContent !== 'string' || !created.fileContent) return null;
  return { fileName: String(created.fileName ?? 'upload.xlsx'), base64: created.fileContent };
}

/** The payload with the file replaced by a reference to the stored file (and the name it was stored under). */
export function withStoredFile(
  payloadStr: string,
  fileId: string,
  size: number,
  fileName?: string,
): string {
  const data = parse(payloadStr);
  if (!data?.created) return payloadStr;
  const { fileContent: _content, ...created } = data.created;
  return JSON.stringify({
    ...data,
    created: { ...created, ...(fileName ? { fileName } : {}), fileId, fileSize: size },
  });
}

/** The stored file a payload refers to (`created.fileId`), if any. */
export function storedFileId(payloadStr: string): string | null {
  const fileId = parse(payloadStr)?.created?.fileId;
  return typeof fileId === 'string' && fileId ? fileId : null;
}

/** For the detail page: the payload with the stored file's content back in (the checker downloads it). */
export function withFileContent(payloadStr: string, base64: string): string {
  const data = parse(payloadStr);
  if (!data?.created) return payloadStr;
  return JSON.stringify({ ...data, created: { ...data.created, fileContent: base64 } });
}

const isSensitiveKey = (k: string): boolean =>
  k === 'password' ||
  k.toLowerCase().includes('password') ||
  k === 'passwordHash' ||
  k === 'hashedPassword' ||
  k === 'pass';

/** Drops password-like fields at every depth. */
export function removeSensitiveFields(obj: any): any {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(removeSensitiveFields);
  const out: any = {};
  for (const k of Object.keys(obj)) {
    if (isSensitiveKey(k)) continue;
    const v = obj[k];
    out[k] = typeof v === 'object' && v !== null ? removeSensitiveFields(v) : v;
  }
  return out;
}

/** Drops raw `fileContent` fields at every depth. */
export function removeFileContent(obj: any): any {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(removeFileContent);
  const out: any = {};
  for (const k of Object.keys(obj)) {
    if (k === 'fileContent') continue;
    const v = obj[k];
    out[k] = typeof v === 'object' && v !== null ? removeFileContent(v) : v;
  }
  return out;
}

const SECTIONS = ['created', 'updated', 'original'] as const;

/** Before storing a submitted change: no secrets, and no file content except for uploads. */
export function sanitizeForStorage(entityType: string, payloadStr: string): string {
  try {
    const parsed = JSON.parse(payloadStr);
    for (const p of SECTIONS) {
      if (!parsed[p]) continue;
      parsed[p] = UPLOAD_ENTITY_TYPES.includes(entityType)
        ? removeSensitiveFields(parsed[p])
        : removeSensitiveFields(removeFileContent(parsed[p]));
    }
    return JSON.stringify(removeSensitiveFields(parsed));
  } catch {
    return payloadStr;
  }
}

/** For the approvals list: uploads unchanged, other payloads without file content or secrets. */
export function sanitizeForList(entityType: string, payloadStr: string): string {
  try {
    if (UPLOAD_ENTITY_TYPES.includes(entityType)) return payloadStr;
    const parsed = JSON.parse(payloadStr);
    for (const p of SECTIONS) {
      if (parsed[p]) parsed[p] = removeSensitiveFields(removeFileContent(parsed[p]));
    }
    return JSON.stringify(removeSensitiveFields(parsed));
  } catch {
    return payloadStr;
  }
}

/** For detail pages: secrets removed, file content kept. */
export function sanitizeKeepFiles(payloadStr: string): string {
  try {
    const parsed = JSON.parse(payloadStr);
    for (const p of SECTIONS) if (parsed[p]) parsed[p] = removeSensitiveFields(parsed[p]);
    return JSON.stringify(parsed);
  } catch {
    return payloadStr;
  }
}

function parse(payload: string): any {
  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

/** Provider ids a payload refers to (in created/updated/original), for name lookups. */
export function collectProviderIds(
  payload: string,
  keys: readonly string[] = ['providerId'],
): string[] {
  const parsed = parse(payload);
  if (!parsed) return [];
  const found = new Set<string>();
  const walk = (obj: any): void => {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      obj.forEach(walk);
      return;
    }
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      if (keys.includes(k) && typeof v === 'string') found.add(v);
      else if (typeof v === 'object' && v !== null) walk(v);
    }
  };
  SECTIONS.forEach((p) => walk(parsed[p]));
  return [...found];
}

/** Replaces provider ids with provider names inside created/updated/original. */
export function replaceProviderIds(
  payload: string,
  names: ReadonlyMap<string, string>,
  keys: readonly string[] = ['providerId'],
): string {
  const parsed = parse(payload);
  if (!parsed || names.size === 0) return payload;
  const replace = (obj: any): any => {
    if (!obj || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(replace);
    const out: any = {};
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      if (keys.includes(k) && typeof v === 'string') out[k] = names.get(v) ?? v;
      else if (typeof v === 'object' && v !== null) out[k] = replace(v);
      else out[k] = v;
    }
    return out;
  };
  for (const p of SECTIONS) if (parsed[p]) parsed[p] = replace(parsed[p]);
  return JSON.stringify(parsed);
}

export interface ChangeSummaryInput {
  entityType: string;
  entityId: string | null;
  payload: string;
}

/** The general approvals list: entity name and provider of a change. */
export function describeGeneralChange(
  change: ChangeSummaryInput,
  providerNames: ReadonlyMap<string, string>,
): { entityName: string; providerName?: string } {
  let entityName = change.entityId || 'N/A';
  let providerName: string | undefined;
  const data = parse(change.payload);
  if (data) {
    const target = data.created || data.updated || data.original;
    if (target) {
      entityName = target.name || change.entityId || 'Unnamed';
      if (change.entityType === 'ScoringRules') entityName = 'Scoring Rules';
      const pId = target.providerId;
      if (pId && providerNames.has(pId)) providerName = providerNames.get(pId);
      else if (change.entityType === 'LoanProvider') providerName = target.name;
    } else if (change.entityType === 'DataProvisioningUpload') {
      entityName = data.created?.fileName;
    }
  }
  return { entityName, providerName };
}

/** The general provider id a change belongs to (list screens). */
export function generalProviderId(payload: string): string | null {
  const data = parse(payload);
  return data?.created?.providerId || data?.updated?.providerId || data?.original?.providerId || null;
}

/** Reversal requests: "Acct … • Txn … • Amt …" (list) or the long labels (detail). */
export function describeReversalChange(
  change: ChangeSummaryInput,
  providerNames: ReadonlyMap<string, string>,
  style: 'list' | 'detail',
): { entityName: string; providerName?: string } {
  const L =
    style === 'list'
      ? { account: 'Acct', amount: 'Amt' }
      : { account: 'Account', amount: 'Amount' };
  let entityName = change.entityId || 'N/A';
  let providerName: string | undefined;
  const data = parse(change.payload);
  const created = style === 'list' ? data?.created : data?.created || data?.updated || data?.original;
  if (!created) return { entityName, providerName };

  const credit = created.creditAccount ? String(created.creditAccount) : null;
  const txId = created.transactionId ? String(created.transactionId) : null;
  const cbsTxId = created.cbsTransactionId ? String(created.cbsTransactionId) : null;
  const amount = created.amount != null ? Number(created.amount) : null;
  const loanId = created.loanId ? String(created.loanId) : null;
  const borrowerId = created.borrowerId ? String(created.borrowerId) : null;
  const isPosted = created.isPosted === true;
  const join = (parts: Array<string | null>) => parts.filter(Boolean).join(' • ') || entityName;

  if (change.entityType === 'LoanReversal' || change.entityType === 'LoanCancel') {
    entityName =
      change.entityType === 'LoanCancel' && cbsTxId
        ? join([
            loanId ? `Loan ${loanId}` : null,
            borrowerId ? `Borrower ${borrowerId}` : null,
            `CBS Txn ${cbsTxId}`,
            amount != null ? `${L.amount} ${amount}` : null,
            isPosted ? '(Posted)' : null,
          ])
        : join([
            loanId ? `Loan ${loanId}` : null,
            borrowerId ? `Borrower ${borrowerId}` : null,
            amount != null ? `${L.amount} ${amount}` : null,
            isPosted ? '(Posted)' : null,
          ]);
  } else if (change.entityType === 'DisbursementCancel' && cbsTxId) {
    entityName = join([
      credit ? `${L.account} ${credit}` : null,
      `CBS Txn ${cbsTxId}`,
      amount != null ? `${L.amount} ${amount}` : null,
    ]);
  } else {
    entityName = join([
      credit ? `${L.account} ${credit}` : null,
      txId ? `Txn ${txId}` : null,
      amount != null ? `${L.amount} ${amount}` : null,
    ]);
  }
  const pId = created.originalProviderId || created.providerId;
  if (pId && providerNames.has(pId)) providerName = providerNames.get(pId);
  return { entityName, providerName };
}

export function reversalProviderId(payload: string): string | null {
  const data = parse(payload);
  return data?.created?.originalProviderId || data?.created?.providerId || null;
}

/** Payment resolutions: what approving does and which payment it settles. */
export function describePaymentChange(change: ChangeSummaryInput): {
  entityName: string;
  providerName?: string;
  requestLabel: string;
} {
  let entityName = change.entityId || 'N/A';
  let providerName: string | undefined;
  const isOrderPayment = change.entityType === 'DirectPaymentResolve';
  const requestLabel = isOrderPayment ? 'Mark Order Payment Paid' : 'Mark Payment Successful';
  const created = parse(change.payload)?.created;
  if (created && isOrderPayment) {
    entityName =
      [
        created.orderRef ? `Order ${created.orderRef}` : null,
        created.borrowerId ? `Customer ${created.borrowerId}` : null,
        created.merchantName ? String(created.merchantName) : null,
        created.transactionId ? `Ref ${created.transactionId}` : null,
      ]
        .filter(Boolean)
        .join(' • ') || entityName;
    providerName = directPaymentMethodLabel(created.method, created.walletType);
  } else if (created) {
    const borrowerId = created.borrowerId ? String(created.borrowerId) : null;
    const loanId = created.loanId ? String(created.loanId) : null;
    const amount = created.amount != null ? Number(created.amount) : null;
    const ftRef = created.ftReference ? String(created.ftReference) : null;
    entityName =
      [
        borrowerId ? `Borrower ${borrowerId}` : null,
        loanId ? `Loan ${loanId}` : null,
        amount != null ? `Amt ${amount}` : null,
        ftRef ? `FT ${ftRef}` : null,
      ]
        .filter(Boolean)
        .join(' • ') || entityName;
    if (created.providerName) providerName = String(created.providerName);
  }
  return { entityName, providerName, requestLabel };
}

/** Merchant changes: the entity's name, or "—". */
export function merchantEntityName(payload: string): string {
  const p = parse(payload);
  return p?.created?.name || p?.updated?.name || p?.original?.name || '—';
}

/**
 * The status a rejected update or deletion gives back to the entity: the one
 * the server recorded when the change was submitted (`statusBeforeChange`),
 * or, for a change queued before it did, the one in the payload's `original`.
 */
export function originalStatusOf(payload: string): string | null {
  const parsed = parse(payload ?? '{}');
  if (typeof parsed?.statusBeforeChange === 'string') return parsed.statusBeforeChange;
  return parsed?.original?.status ?? parsed?.created?.status ?? null;
}
