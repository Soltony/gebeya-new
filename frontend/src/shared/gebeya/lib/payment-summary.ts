/* Moved from gebeya/src/lib/telegram/payment-summary.ts; imports adapted to AppCore. */
/**
 * What the Mini App shows about paying for a Telegram order, derived from the
 * order's payment attempts. No server dependencies, so client components can
 * import the types. Mirrors backend/src/modules/telegram/domain/payment-summary.ts.
 */
import { maskPhone } from '@/shared/gebeya/lib/phone';
import {
  CHECKOUT_IN_FLIGHT_SECONDS,
  checkoutPath,
  YAGOUT_CHECKOUT_METHOD,
  YAGOUT_LABEL,
} from '@/shared/gebeya/lib/yagout-checkout';

/** A new prompt can be sent this long after the previous one. */
export const PAYMENT_RESEND_AFTER_SECONDS = 60;
/**
 * By then the customer has answered the prompt (or it timed out on the
 * phone). If the bank has not reported back, the customer may well have paid,
 * so the Mini App stops urging them to check their phone.
 */
export const PAYMENT_PROMPT_ANSWERED_SECONDS = 120;
/** Customers cannot cancel while a prompt this recent may still be approved. */
export const PAYMENT_CANCEL_BLOCK_MINUTES = 10;

export type TelegramPaymentState = 'UNPAID' | 'AWAITING_PIN' | 'PROCESSING' | 'PAID';

/** NIB_PUSH: NIB USSD push. YAGOUT_CHECKOUT: the customer pays on YagoutPay's own page. */
export type PaymentOptionKind = 'NIB_PUSH' | 'YAGOUT_CHECKOUT';

/** One way to pay an order online. */
export type PaymentOption = {
  /** What the pay endpoint takes as `method`: "nib" or "yagout". */
  id: string;
  kind: PaymentOptionKind;
  /** Name shown to the customer, e.g. "NIB Bank" or "YagoutPay". */
  label: string;
};

export const NIB_PAYMENT_OPTION: PaymentOption = { id: 'nib', kind: 'NIB_PUSH', label: 'NIB Bank' };

export const YAGOUT_PAYMENT_OPTION: PaymentOption = {
  id: 'yagout',
  kind: 'YAGOUT_CHECKOUT',
  label: YAGOUT_LABEL,
};

/** How an attempt was paid (USSD_PUSH when the method is not given); null for a super-app gateway payment. */
export function paymentOptionOf(attempt: { method?: string | null }): PaymentOption | null {
  if (attempt.method === YAGOUT_CHECKOUT_METHOD) return YAGOUT_PAYMENT_OPTION;
  if (attempt.method == null || attempt.method === 'USSD_PUSH') return NIB_PAYMENT_OPTION;
  return null;
}

/**
 * A YagoutPay checkout the customer may still be paying on YagoutPay's page.
 * Only its return tells, so no other payment may start meanwhile.
 */
export function isCheckoutInFlight(
  attempt: { method?: string | null; status: string; createdAt: Date | string },
  now = new Date(),
): boolean {
  return (
    attempt.method === YAGOUT_CHECKOUT_METHOD &&
    attempt.status === 'AWAITING_PIN' &&
    now.getTime() - new Date(attempt.createdAt).getTime() < CHECKOUT_IN_FLIGHT_SECONDS * 1000
  );
}

export type TelegramOrderPayment = {
  /** False when no online payment method is configured on the server. */
  enabled: boolean;
  /** False when the merchant has no NIB account on file to receive the payment. */
  merchantCanReceive: boolean;
  state: TelegramPaymentState;
  /** Whether the customer can send (or resend) a payment prompt now. */
  canPay: boolean;
  amount: number;
  /** Masked phone that receives the prompt. */
  phone: string;
  /** Why the last attempt failed, or a note about the one in progress. */
  message: string | null;
  /** When the prompt now waiting for the PIN was sent (AWAITING_PIN only). */
  promptSentAt: string | null;
  /** The bank's FT, or YagoutPay's reference for a YagoutPay payment. */
  cbsReference: string | null;
  paidAt: string | null;
  /** The ways the customer can pay, first one preselected (empty when none is configured). */
  methods: PaymentOption[];
  /** How the payment in `state` was made (or the last attempt that failed); null when there is none. */
  via: PaymentOption | null;
  /** The page that takes the customer to YagoutPay, while they can still pay there. */
  checkoutUrl: string | null;
};

export type PaymentAttemptForSummary = {
  status: string;
  statusDesc: string | null;
  amount: number;
  createdAt: Date | string;
  completedAt: Date | string | null;
  ft: { cbsReference: string } | null;
  /** USSD_PUSH (NIB) when not given. */
  method?: string | null;
  /** Our reference: a YagoutPay checkout's hand-off page goes by it. */
  transactionId?: string;
};

const OPEN = ['PENDING', 'AWAITING_PIN'];

function iso(value: Date | string | null): string | null {
  return value ? new Date(value).toISOString() : null;
}

/** The note shown with an open attempt, if any. */
function openMessage(attempt: PaymentAttemptForSummary, inFlight: boolean): string | null {
  if (attempt.method === YAGOUT_CHECKOUT_METHOD) {
    if (inFlight) return null;
    // The customer left YagoutPay's page, or what it sent back was not a result.
    return `We didn't get a result for your ${YAGOUT_LABEL} payment. If money left your account, don't pay again — we'll confirm it. Otherwise you can try again.`;
  }
  // PENDING here means the bank never answered the request.
  return attempt.status === 'PENDING'
    ? "We couldn't confirm the prompt was sent. If it doesn't arrive, send it again in a minute."
    : null;
}

/** `attempts` newest first. */
export function summarizeTelegramPayment(
  order: { status: string; totalAmount: number; borrowerId: string },
  attempts: PaymentAttemptForSummary[],
  options: { methods: PaymentOption[]; merchantCanReceive: boolean; now?: Date },
): TelegramOrderPayment {
  const now = options.now ?? new Date();
  const enabled = options.methods.length > 0;
  const base: TelegramOrderPayment = {
    enabled,
    merchantCanReceive: options.merchantCanReceive,
    state: 'UNPAID',
    canPay: false,
    amount: order.totalAmount,
    phone: maskPhone(order.borrowerId),
    message: null,
    promptSentAt: null,
    cbsReference: null,
    paidAt: null,
    methods: options.methods,
    via: null,
    checkoutUrl: null,
  };

  // Any confirmed attempt wins, even an older one settled by a late callback.
  const paid = attempts.find((a) => a.status === 'COMPLETED');
  if (paid) {
    return {
      ...base,
      state: 'PAID',
      amount: paid.amount,
      cbsReference: paid.ft?.cbsReference ?? null,
      paidAt: iso(paid.completedAt),
      via: paymentOptionOf(paid),
    };
  }
  const processing = attempts.find((a) => a.status === 'PROCESSING');
  if (processing) return { ...base, state: 'PROCESSING', via: paymentOptionOf(processing) };

  const payable = enabled && options.merchantCanReceive && order.status === 'ON_DELIVERY';
  const latest = attempts[0];

  // A prompt the bank has not answered may have been approved, even behind a
  // newer attempt that failed: offering "Pay" again could charge twice.
  const open = attempts.find((a) => OPEN.includes(a.status));
  if (open) {
    const ageSeconds = (now.getTime() - new Date(open.createdAt).getTime()) / 1000;
    // Nothing new while the customer may still be paying on YagoutPay's page.
    const inFlight = attempts.find((a) => isCheckoutInFlight(a, now));
    return {
      ...base,
      state: 'AWAITING_PIN',
      promptSentAt: iso(open.createdAt),
      canPay: payable && !inFlight && ageSeconds >= PAYMENT_RESEND_AFTER_SECONDS,
      message: openMessage(open, isCheckoutInFlight(open, now)),
      via: paymentOptionOf(open),
      checkoutUrl: payable && inFlight?.transactionId ? checkoutPath(inFlight.transactionId) : null,
    };
  }

  const lastFailed = latest?.status === 'FAILED' ? latest : null;
  return {
    ...base,
    canPay: payable,
    message: lastFailed ? lastFailed.statusDesc || 'The payment was not completed.' : null,
    via: lastFailed ? paymentOptionOf(lastFailed) : null,
  };
}
