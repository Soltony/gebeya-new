/**
 * YagoutPay's hosted checkout (https://portal.yagoutpay.com/docs): we create a
 * session for an amount, the customer pays it on YagoutPay's page, and the
 * session's status says how that ended. What we send, and how an answer is read.
 */
import type { PushResult } from '#modules/nib-push/domain/outcome.js';

export const YAGOUT_CURRENCY = 'ETB';

/** The least YagoutPay takes. */
export const YAGOUT_MIN_AMOUNT = 1;

const DESCRIPTION_MAX = 500;

/** This payment cannot be made on YagoutPay (nothing is sent). */
export class YagoutRequestError extends Error {}

/** Body of POST /checkout/sessions. */
export type YagoutSessionRequest = {
  /** Our reference for the attempt; YagoutPay knows the session by it too. */
  requestId: string;
  amount: number;
  description: string;
  /** 09XXXXXXXX or 07XXXXXXXX; left out when the customer's number is no Ethiopian mobile. */
  customerPhone?: string;
  /** Where YagoutPay sends the browser when it is done, however it ended. */
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
};

export type YagoutSessionInput = {
  transactionRef: string;
  amount: number;
  /** Shown on YagoutPay's page, e.g. "Order #UMU9VF". */
  description: string;
  /** As we keep it: 251XXXXXXXXX. */
  customerPhone: string;
  returnUrl: string;
};

/** 0911223344 for 251911223344; null when it is no Ethiopian mobile number (9… or 7…). */
export function localPhone(phone: string): string | null {
  const national = /^(?:\+?251|0)?([79]\d{8})$/.exec(phone.replace(/[\s-]/g, ''))?.[1];
  return national ? `0${national}` : null;
}

export function buildSessionRequest(input: YagoutSessionInput): YagoutSessionRequest {
  if (!Number.isFinite(input.amount) || input.amount < YAGOUT_MIN_AMOUNT) {
    throw new YagoutRequestError(
      `YagoutPay takes ${YAGOUT_MIN_AMOUNT} ${YAGOUT_CURRENCY} or more, not ${input.amount}.`,
    );
  }
  const phone = localPhone(input.customerPhone);
  return {
    requestId: input.transactionRef,
    amount: input.amount,
    description: input.description.slice(0, DESCRIPTION_MAX),
    ...(phone ? { customerPhone: phone } : {}),
    // One address for all three: which one the browser was sent to proves
    // nothing, so the return asks YagoutPay how the payment stands.
    successUrl: input.returnUrl,
    failUrl: input.returnUrl,
    cancelUrl: input.returnUrl,
  };
}

/** A session as YagoutPay describes it (`data` of its answers). */
export type YagoutSession = {
  /** YagoutPay's own reference, the one to quote to it, e.g. 2a12ffc8-1d67-46f8-87ba-3b62000e8ac7. */
  sessionId: string | null;
  requestId: string | null;
  /** open, pending, completed, failed, expired or cancelled. */
  status: string;
  amount: number | null;
  currency: string | null;
  /** What the customer paid with, e.g. TELEBIRR. */
  paymentMethod: string | null;
};

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function money(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

/** The session in an answer's `data`; null when it is not one. */
export function readSession(data: unknown): YagoutSession | null {
  if (!data || typeof data !== 'object') return null;
  const fields = data as Record<string, unknown>;
  const status = text(fields.status)?.toLowerCase();
  if (!status) return null;
  return {
    sessionId: text(fields.sessionId),
    requestId: text(fields.requestId),
    status,
    amount: money(fields.amount),
    currency: text(fields.currency)?.toUpperCase() ?? null,
    paymentMethod: text(fields.paymentMethod),
  };
}

/**
 * Shown to the customer. YagoutPay may still find, for a few hours, that a
 * payment it gave up on was made after all, hence the advice on the first two.
 */
const NOT_PAID: Record<string, string> = {
  failed:
    "The payment didn't go through. If money left your account, don't pay again: we'll confirm it.",
  expired:
    "The payment wasn't finished in time. If money left your account, don't pay again: we'll confirm it.",
  cancelled: 'The payment was cancelled.',
};

const cents = (amount: number) => Math.round(amount * 100);

/**
 * What a session says about our attempt, for settling it; null while it has no
 * result (the customer has not paid yet, or YagoutPay is waiting for the wallet).
 * Only "completed" is a payment. One that does not cover the order goes to an
 * operator instead.
 */
export function judgeSession(
  session: YagoutSession,
  attempt: { transactionRef: string; amount: number; sandbox: boolean },
): PushResult | null {
  const result = (outcome: PushResult['outcome'], statusDesc: string): PushResult => ({
    outcome,
    transactionRef: attempt.transactionRef,
    statusDesc,
    // YagoutPay references unpaid sessions too: only a payment's is recorded.
    cbsReference: outcome === 'FAILED' ? null : session.sessionId,
    payerAccount: null,
    amount: null,
  });

  const notPaid = NOT_PAID[session.status];
  if (notPaid) return result('FAILED', notPaid);
  if (session.status !== 'completed') return null;

  if (session.currency !== null && session.currency !== YAGOUT_CURRENCY) {
    return result(
      'PROCESSING',
      `YagoutPay reported the payment in ${session.currency}, not ${YAGOUT_CURRENCY}.`,
    );
  }
  if (session.amount !== null && cents(session.amount) < cents(attempt.amount)) {
    return {
      ...result(
        'PROCESSING',
        `YagoutPay reported ${session.amount} paid; ${attempt.amount} was requested.`,
      ),
      amount: session.amount,
    };
  }
  const paid = attempt.sandbox
    ? "Test payment on YagoutPay's sandbox: no money moved."
    : 'Paid on YagoutPay.';
  return { ...result('SUCCESS', paid), amount: attempt.amount };
}
