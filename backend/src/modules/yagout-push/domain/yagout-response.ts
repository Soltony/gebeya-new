/**
 * Reads YagoutPay's answer to an API Integration request (integration
 * document, section 4B): an envelope { merchantId, status, statusMessage,
 * response } whose `response` decrypts to { txn_response, pg_details, ... }.
 *
 * YagoutPay documents no status enquiry and no callback for this flow, so the
 * answer is the only word on the payment we get. Only an answer that says so
 * plainly settles it: "Successful" with code 0 is paid, an explicit failure
 * is failed, and everything else — a pending status, an unreadable answer, an
 * answer for another order — leaves the payment open for an operator, who
 * can check YagoutPay's portal. A request YagoutPay refused outright (an
 * error envelope with no transaction in it) never reached a wallet, so it
 * fails.
 */
import type { PushResult } from '#modules/nib-push/domain/outcome.js';

/** Decrypted txn_response (document page 22). */
export type YagoutTxnResponse = {
  agId: string;
  meId: string;
  orderNo: string;
  amount: string;
  country: string;
  currency: string;
  txnDate: string;
  txnTime: string;
  /** Aggregator reference. */
  agRef: string;
  /** Gateway reference, e.g. AG_20250509_70404212c3018f132baf: the one to quote to YagoutPay. */
  pgRef: string;
  status: string;
  resCode: string;
  resMessage: string;
};

export type WalletPushVerdict = {
  /** SUCCESS or FAILED when the answer settles the payment; null when it does not. */
  result: PushResult | null;
  /** What the answer said, for operators (the attempt's statusDesc when nothing is settled). */
  reason: string;
  txn: YagoutTxnResponse | null;
  /** The decrypted response, for the payment log; null when there was none. */
  decrypted: unknown;
};

export type WalletPushAnswer = { httpStatus: number; body: unknown };

const SUCCESS_STATUSES = ['successful', 'success'];

/** Statuses that say the payment did not happen. Anything unrecognised is not taken as a failure. */
const FAILURE_STATUS =
  /^(failed|failure|fail|declined|rejected|cancell?ed|expired|timeout|timed ?out|unsuccessful|error|aborted)$/i;

const MESSAGE_MAX = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' ? value.trim() : '';
}

function field(record: Record<string, unknown>, ...names: string[]): string {
  for (const name of names) {
    const value = text(record[name]);
    if (value) return value;
  }
  return '';
}

/** The hosted flow's positional form, in case the API ever answers with it. */
function fromPipes(plain: string): YagoutTxnResponse {
  const f = plain.split('|').map((part) => part.trim());
  const at = (index: number) => f[index] ?? '';
  return {
    agId: at(0),
    meId: at(1),
    orderNo: at(2),
    amount: at(3),
    country: at(4),
    currency: at(5),
    txnDate: at(6),
    txnTime: at(7),
    agRef: at(8),
    pgRef: at(9),
    status: at(10),
    resCode: at(11),
    resMessage: at(12),
  };
}

/** The transaction result in a decrypted response, or null when it holds none. */
export function readTxnResponse(decrypted: unknown): YagoutTxnResponse | null {
  if (typeof decrypted === 'string') return decrypted.includes('|') ? fromPipes(decrypted) : null;
  if (!isRecord(decrypted)) return null;

  const inner = decrypted.txn_response ?? decrypted.txnResponse;
  if (typeof inner === 'string') return inner.includes('|') ? fromPipes(inner) : null;
  const txn = isRecord(inner) ? inner : 'status' in decrypted ? decrypted : null;
  if (!txn) return null;

  const response: YagoutTxnResponse = {
    agId: field(txn, 'ag_id', 'agId'),
    meId: field(txn, 'me_id', 'meId'),
    orderNo: field(txn, 'order_no', 'orderNo'),
    amount: field(txn, 'amount'),
    country: field(txn, 'country'),
    currency: field(txn, 'currency'),
    txnDate: field(txn, 'txn_date', 'txnDate'),
    txnTime: field(txn, 'txn_time', 'txnTime'),
    agRef: field(txn, 'ag_ref', 'agRef'),
    pgRef: field(txn, 'pg_ref', 'pgRef'),
    status: field(txn, 'status'),
    resCode: field(txn, 'res_code', 'resCode'),
    resMessage: field(txn, 'res_message', 'resMessage'),
  };
  return response.status || response.resCode ? response : null;
}

function clip(value: string): string {
  return value.length > MESSAGE_MAX ? `${value.slice(0, MESSAGE_MAX)}…` : value;
}

/** A short human message from an error envelope or a plain-text body. */
function envelopeMessage(body: unknown): string | null {
  if (typeof body === 'string') return body.trim() ? clip(body.trim()) : null;
  if (!isRecord(body)) return null;
  const message =
    field(body, 'statusMessage', 'message', 'error', 'details') || field(body, 'status');
  return message ? clip(message) : null;
}

function amountOf(value: string): number | null {
  if (!value) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function noResult(reason: string, extra: Partial<WalletPushVerdict> = {}): WalletPushVerdict {
  return { result: null, reason, txn: null, decrypted: null, ...extra };
}

function failed(statusDesc: string, extra: Partial<WalletPushVerdict> = {}): WalletPushVerdict {
  return {
    result: {
      outcome: 'FAILED',
      transactionRef: null,
      statusDesc,
      cbsReference: null,
      payerAccount: null,
      amount: null,
    },
    reason: statusDesc,
    txn: null,
    decrypted: null,
    ...extra,
  };
}

/** What a transaction result says about the payment. */
export function judgeTxnResponse(
  txn: YagoutTxnResponse,
): Pick<WalletPushVerdict, 'result' | 'reason'> {
  const status = txn.status.toLowerCase();
  const said = [txn.status || 'no status', txn.resCode ? `code ${txn.resCode}` : null]
    .filter(Boolean)
    .join(', ');
  const message = txn.resMessage && txn.resMessage !== txn.status ? `: ${txn.resMessage}` : '';

  // The word and the code must agree before money counts as received.
  if (SUCCESS_STATUSES.includes(status) && txn.resCode === '0') {
    return {
      result: {
        outcome: 'SUCCESS',
        transactionRef: txn.orderNo || null,
        statusDesc: txn.resMessage || txn.status,
        // Recorded like an FT: one gateway reference settles one payment.
        cbsReference: txn.pgRef || txn.agRef || null,
        payerAccount: null,
        amount: amountOf(txn.amount),
      },
      reason: `YagoutPay reported ${said}${message}.`,
    };
  }
  if (FAILURE_STATUS.test(status)) {
    const statusDesc = txn.resMessage || txn.status;
    return {
      result: {
        outcome: 'FAILED',
        transactionRef: txn.orderNo || null,
        statusDesc,
        // YagoutPay references failed transactions too; that is no sign money moved.
        cbsReference: null,
        payerAccount: null,
        amount: amountOf(txn.amount),
      },
      reason: statusDesc,
    };
  }
  return {
    result: null,
    reason: `YagoutPay reported ${said}${message}, which is not a final result.`,
  };
}

/**
 * Judges the API's answer to our request. `open` decrypts and parses the
 * envelope's `response` (it throws when it cannot); `expected` is what we
 * sent, which the answer must be about.
 */
export function judgeWalletPushAnswer(
  answer: WalletPushAnswer,
  open: (encrypted: string) => unknown,
  expected: { orderNo: string; merchantId: string },
): WalletPushVerdict {
  const { httpStatus, body } = answer;
  // A server fault may come after the wallet was asked.
  if (httpStatus >= 500) {
    const message = envelopeMessage(body);
    return noResult(`YagoutPay answered HTTP ${httpStatus}${message ? ` (${message})` : ''}.`);
  }

  const encrypted =
    isRecord(body) && typeof body.response === 'string' && body.response.trim()
      ? body.response.trim()
      : null;
  const message = envelopeMessage(body) ?? `HTTP ${httpStatus}`;
  // A client error, or an envelope that says it failed, with no transaction in
  // it: refused before any wallet was asked.
  const envelopeStatus = isRecord(body) ? text(body.status).toLowerCase() : '';
  const refused =
    httpStatus >= 400 || (envelopeStatus !== '' && !SUCCESS_STATUSES.includes(envelopeStatus));

  if (!encrypted) {
    if (refused) return failed(`YagoutPay refused the request: ${message}`);
    return noResult(`YagoutPay answered without a result (${message}).`);
  }

  let decrypted: unknown;
  try {
    decrypted = open(encrypted);
  } catch {
    return noResult("YagoutPay's answer could not be decrypted with our key.");
  }
  const txn = readTxnResponse(decrypted);
  if (!txn) {
    if (refused) return failed(`YagoutPay refused the request: ${message}`, { decrypted });
    return noResult("YagoutPay's answer has no transaction result.", { decrypted });
  }

  if (txn.orderNo && txn.orderNo !== expected.orderNo) {
    return noResult(`YagoutPay's answer is for order ${txn.orderNo}, not this request.`, {
      decrypted,
      txn,
    });
  }
  if (txn.meId && txn.meId !== expected.merchantId) {
    return noResult(`YagoutPay's answer is for merchant ${txn.meId}, not ours.`, {
      decrypted,
      txn,
    });
  }
  return { ...judgeTxnResponse(txn), txn, decrypted };
}
