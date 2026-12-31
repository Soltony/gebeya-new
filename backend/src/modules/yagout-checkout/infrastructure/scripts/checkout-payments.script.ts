import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { orderRef } from '#modules/marketplace/domain/order-status.js';
import {
  PushStatus,
  pushPaymentsScript,
  type PushTransition,
} from '#modules/nib-push/infrastructure/scripts/push-payments.script.js';
import { customerNotificationsScript } from '#modules/storefront/infrastructure/scripts/customer-notifications.script.js';
import { WEB_CHANNEL } from '#modules/telegram/infrastructure/scripts/orders.script.js';
import type {
  YagoutCheckoutView,
  YagoutWebhookDelivery,
  YagoutWebhookOutcome,
} from '#modules/yagout-checkout/application/yagout-checkout.ports.js';
import {
  CHECKOUT_IN_FLIGHT_SECONDS,
  checkoutPath,
  checkoutResultPath,
  YAGOUT_CHECKOUT_METHOD,
} from '#modules/yagout-checkout/domain/checkout.js';
import {
  buildSessionRequest,
  judgeSession,
  type YagoutSession,
} from '#modules/yagout-checkout/domain/yagout-session.js';
import {
  isCheckoutEvent,
  isPaidEvent,
  readEvent,
} from '#modules/yagout-checkout/domain/yagout-webhook.js';
import { isYagoutSignature } from '#modules/yagout-checkout/infrastructure/webhook-signature.js';
import { YagoutCheckoutConfigError, yagoutCheckoutConfigScript } from './config.script.js';
import { YagoutApiError, yagoutClientScript, YagoutNetworkError } from './yagout-client.script.js';

/**
 * YagoutPay checkout for direct orders (https://portal.yagoutpay.com/docs): we
 * open a session for the order's amount, the customer pays it on YagoutPay's
 * page, and YagoutPay is asked how it ended. Each attempt is a
 * DirectPendingPayment row, method YAGOUT_CHECKOUT.
 *
 *   AWAITING_PIN ──completed──────────────────► COMPLETED (PROCESSING if it is not enough)
 *        │  └──────failed, expired, cancelled─► FAILED ──completed after all──► COMPLETED
 *        └─ no result in time ──► PENDING ──as above──► …
 *
 * Only the answer to our own status call settles a payment. The customer coming
 * back, a webhook, an open order page and a background job are all just reasons
 * to ask, so none of them can be forged into a payment, and one going missing
 * loses nothing.
 *
 * Results settle exactly like an NIB push (pushPaymentsScript.applyPushOutcome):
 * order delivered, stock committed, duplicates flagged, customer told. While an
 * attempt may still be paid (CHECKOUT_IN_FLIGHT_SECONDS) no other payment is
 * started for the order.
 */

const INTEGRATION = 'YAGOUTPAY_CHECKOUT';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/**
 * How long YagoutPay is asked about an attempt in each status, and how often at
 * most: while the customer has the order open, and in the background. It goes on
 * after a failure because YagoutPay may find for a few hours that a payment it
 * gave up on was made after all.
 */
const CHECKS: Record<string, { forMs: number; pageMs: number; backgroundMs: number }> = {
  [PushStatus.AWAITING_PIN]: { forMs: 24 * HOUR, pageMs: 5 * SECOND, backgroundMs: 30 * SECOND },
  [PushStatus.PENDING]: { forMs: 24 * HOUR, pageMs: 5 * SECOND, backgroundMs: 5 * MINUTE },
  [PushStatus.FAILED]: { forMs: 6 * HOUR, pageMs: 30 * SECOND, backgroundMs: 15 * MINUTE },
};

/** The customer just came back from paying: the last answer is likely out of date. */
const RETURN_MS = 1 * SECOND;

/** Attempts one background run asks about; the next run goes on with the rest. */
const BACKGROUND_BATCH = 100;

/** A problem that repeats is logged this often. */
const PROBLEM_LOG_MS = MINUTE;

const PAYMENT_METHOD_MAX = 50;

const attemptSelect = {
  id: true,
  transactionId: true,
  orderId: true,
  borrowerId: true,
  amount: true,
  status: true,
  statusDesc: true,
  checkoutUrl: true,
  statusCheckedAt: true,
  createdAt: true,
} as const;

type Attempt = {
  id: string;
  transactionId: string;
  orderId: string;
  borrowerId: string;
  amount: number;
  status: string;
  statusDesc: string | null;
  /** Null on attempts from before YagoutPay's API (until 2026-12): it cannot be asked about those. */
  checkoutUrl: string | null;
  statusCheckedAt: Date | null;
  createdAt: Date;
};

/**
 * What asking about an attempt came to: what changed, or why nothing did.
 * NO_ANSWER: YagoutPay cannot be reached for now. REFUSED: it did not answer for
 * this attempt.
 */
type Checked = PushTransition | 'NO_CHANGE' | 'NOT_ASKED' | 'NO_ANSWER' | 'REFUSED';

const isTransition = (checked: Checked): checked is PushTransition => typeof checked === 'object';

export type StartCheckoutInput = {
  orderId: string;
  borrowerId: string;
  merchantId: string;
  amount: number;
  /** 251XXXXXXXXX; goes to YagoutPay with the request. */
  customerPhone: string;
  request?: { ipAddress?: string; userAgent?: string };
};

export type StartCheckoutResult = {
  status: 'AWAITING_PIN';
  transactionRef: string;
  /** Our link that takes the customer to YagoutPay. */
  checkoutUrl: string;
};

let lastProblem = { text: '', at: 0 };

/** The order page of a web shop order; Telegram customers have none to land on. */
function orderPagePath(channel: string, orderId: string): string | null {
  return channel === WEB_CHANNEL ? `/store/orders/${orderId}` : null;
}

/** Phone numbers are masked in logs: 2519****6017. */
function mask(value: string): string {
  return value.length <= 8 ? '****' : `${value.slice(0, 4)}****${value.slice(-4)}`;
}

/** In an answer, what opens the payment for whoever has it: the pages' addresses and the token in them. */
const OPENS_PAYMENT = /^(checkoutUrl|formUrl)$|token/i;

/** An answer as the payment log keeps it: without what opens the payment, or full numbers. */
function forLog(key: string, value: unknown): unknown {
  if (OPENS_PAYMENT.test(key)) return undefined;
  return typeof value === 'string' && /phone|mobile|msisdn|account/i.test(key)
    ? mask(value)
    : value;
}

/** YagoutPay checkout payments: start one, show it, and find out how it ended. */
export function yagoutCheckoutPaymentsScript(deps: ScriptDeps) {
  const {
    prisma,
    createAuditLog,
    newAuditCorrelationId,
    auditExternalApiRequest,
    auditExternalApiResponse,
    auditExternalApiError,
    console,
  } = deps;
  const { getYagoutCheckoutConfig, getYagoutWebhookSecret } = yagoutCheckoutConfigScript(deps);
  const { createSession, getSession } = yagoutClientScript(deps);
  const { applyPushOutcome, newTransactionRef } = pushPaymentsScript(deps);
  const { notifyPaymentUpdate } = customerNotificationsScript(deps);

  /**
   * Opens a session for `amount` and records the attempt, for the customer to
   * pay on YagoutPay's page. Throws YagoutCheckoutConfigError, YagoutRequestError,
   * YagoutNetworkError or YagoutApiError, with nothing recorded: without its page
   * a session cannot be paid, and it ends by itself.
   */
  async function startCheckout(input: StartCheckoutInput): Promise<StartCheckoutResult> {
    const config = getYagoutCheckoutConfig();
    const transactionRef = newTransactionRef();
    const amount = Math.round(input.amount * 100) / 100;
    const body = buildSessionRequest({
      transactionRef,
      amount,
      description: `Order ${orderRef(input.orderId)}`,
      customerPhone: input.customerPhone,
      returnUrl: config.returnUrl(transactionRef),
    });

    const audit = {
      actorId: input.borrowerId,
      ipAddress: input.request?.ipAddress,
      userAgent: input.request?.userAgent,
      integration: INTEGRATION,
      entity: 'ORDER',
      entityId: input.orderId,
      correlationId: newAuditCorrelationId(),
    };
    const request = {
      method: 'POST',
      url: `${config.baseUrl}/checkout/sessions`,
      body: { ...body, customerPhone: body.customerPhone && mask(input.customerPhone) },
    };
    await auditExternalApiRequest(audit, request).catch(() => null);
    const startedAt = Date.now();
    let created: Awaited<ReturnType<typeof createSession>>;
    try {
      created = await createSession(body);
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      await auditExternalApiError(audit, error, { durationMs, request }).catch(() => null);
      throw error;
    }
    const durationMs = Date.now() - startedAt;
    await auditExternalApiResponse(audit, { body: created.session, durationMs }).catch(() => null);

    await prisma.directPendingPayment.create({
      data: {
        transactionId: transactionRef,
        orderId: input.orderId,
        borrowerId: input.borrowerId,
        merchantId: input.merchantId,
        amount,
        status: PushStatus.AWAITING_PIN,
        method: YAGOUT_CHECKOUT_METHOD,
        customerPhone: input.customerPhone,
        checkoutUrl: created.checkoutUrl,
        sandbox: config.sandbox,
        // The session is new, so there is nothing to ask about yet.
        statusCheckedAt: new Date(),
      },
    });
    await createAuditLog({
      actorId: input.borrowerId,
      action: 'DIRECT_PAYMENT_PUSH_REQUEST',
      entity: 'ORDER',
      entityId: input.orderId,
      details: {
        method: YAGOUT_CHECKOUT_METHOD,
        transactionRef,
        sessionId: created.session.sessionId,
        amount,
        merchantId: input.merchantId,
        customerPhone: mask(input.customerPhone),
        ...(config.sandbox ? { sandbox: true } : {}),
      },
    });

    return { status: 'AWAITING_PIN', transactionRef, checkoutUrl: checkoutPath(transactionRef) };
  }

  // ---------------------------------------------------------------------------
  // Asking YagoutPay how a payment stands
  // ---------------------------------------------------------------------------

  function noteProblem(transactionRef: string, error: Error): void {
    if (lastProblem.text === error.message && Date.now() - lastProblem.at < PROBLEM_LOG_MS) return;
    lastProblem = { text: error.message, at: Date.now() };
    console.warn(
      '[yagout-checkout] YagoutPay did not say how a payment stands; asking again later',
      {
        transactionRef,
        error: error.message,
      },
    );
  }

  /** Keeps the answer that settled an attempt in PaymentTransaction, as NIB callbacks are kept. */
  async function keepAnswer(
    attempt: Attempt,
    answer: { session: YagoutSession; data: Record<string, unknown> },
    outcome: string,
  ): Promise<void> {
    const { paymentMethod, sessionId } = answer.session;
    try {
      const payload = JSON.stringify({ outcome, session: answer.data }, forLog);
      const kept = { txnRef: sessionId, status: 'PROCESSED', payload };
      await prisma.paymentTransaction.upsert({
        where: { transactionId: attempt.transactionId },
        create: { transactionId: attempt.transactionId, paymentType: 'DIRECT', ...kept },
        update: kept,
      });
      if (paymentMethod) {
        await prisma.directPendingPayment.updateMany({
          where: { id: attempt.id },
          data: { walletType: paymentMethod.slice(0, PAYMENT_METHOD_MAX) },
        });
      }
    } catch (error) {
      // The payment itself is recorded.
      console.error('[yagout-checkout] failed to keep the answer', {
        transactionRef: attempt.transactionId,
        error: String(error),
      });
    }
  }

  /** Asks how an attempt stands and records what the answer changes. */
  async function ask(attempt: Attempt): Promise<Checked> {
    let answer: Awaited<ReturnType<typeof getSession>>;
    try {
      answer = await getSession(attempt.transactionId);
    } catch (error) {
      if (error instanceof YagoutNetworkError || error instanceof YagoutCheckoutConfigError) {
        noteProblem(attempt.transactionId, error);
        return 'NO_ANSWER';
      }
      if (error instanceof YagoutApiError) {
        noteProblem(attempt.transactionId, error);
        return 'REFUSED';
      }
      throw error;
    }

    const result = judgeSession(answer.session, {
      transactionRef: attempt.transactionId,
      amount: attempt.amount,
      sandbox: getYagoutCheckoutConfig().sandbox,
    });
    if (!result) return 'NO_CHANGE';
    const transition = await applyPushOutcome(attempt.id, result, 'STATUS', {
      successIsFinal: true,
    });
    if (!transition) return 'NO_CHANGE';
    console.log('[yagout-checkout] payment settled', {
      transactionRef: attempt.transactionId,
      changed: `${transition.from} -> ${transition.to}`,
    });
    await keepAnswer(attempt, answer, result.outcome);
    return transition;
  }

  /** Whether an answer could still change the attempt (settled ones, and those from before the API, cannot). */
  function isUndecided(attempt: Attempt): boolean {
    return attempt.checkoutUrl !== null && attempt.status in CHECKS;
  }

  /** `ask`, unless someone did less than `everyMs` ago or the attempt is too old to change. */
  async function askIfDue(attempt: Attempt, everyMs: number, now: Date): Promise<Checked> {
    const check = CHECKS[attempt.status];
    if (!check || !isUndecided(attempt)) return 'NOT_ASKED';
    if (now.getTime() - attempt.createdAt.getTime() > check.forMs) return 'NOT_ASKED';
    const lastAsked = attempt.statusCheckedAt;
    if (lastAsked && now.getTime() - lastAsked.getTime() < everyMs) return 'NOT_ASKED';

    // Checked again as the time is moved on, so two pages or servers do not ask at once.
    const claim = await prisma.directPendingPayment.updateMany({
      where: {
        id: attempt.id,
        status: attempt.status,
        OR: [
          { statusCheckedAt: null },
          { statusCheckedAt: { lte: new Date(now.getTime() - everyMs) } },
        ],
      },
      data: { statusCheckedAt: now },
    });
    return claim.count === 0 ? 'NOT_ASKED' : ask(attempt);
  }

  async function notify(transition: PushTransition): Promise<void> {
    try {
      await notifyPaymentUpdate(transition);
    } catch (error) {
      // The payment is recorded; a failed notice must not undo that.
      console.error('[yagout-checkout] could not notify the customer', {
        transactionRef: transition.transactionRef,
        error: String(error),
      });
    }
  }

  /**
   * An order's checkouts that may still change, asked about again. Called while
   * the customer has the order open and before another payment starts. Returns
   * what changed, for the caller to notify.
   */
  async function refreshOrderCheckouts(
    order: { orderId: string; borrowerId: string },
    now = new Date(),
  ): Promise<PushTransition[]> {
    const attempts = await prisma.directPendingPayment.findMany({
      where: {
        ...order,
        method: YAGOUT_CHECKOUT_METHOD,
        status: { in: Object.keys(CHECKS) },
        checkoutUrl: { not: null },
      },
      select: attemptSelect,
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    const transitions: PushTransition[] = [];
    for (const attempt of attempts) {
      const checked = await askIfDue(attempt, CHECKS[attempt.status]!.pageMs, now);
      if (isTransition(checked)) transitions.push(checked);
      if (checked === 'NO_ANSWER') break;
    }
    await closeStaleCheckouts(order, now);
    return transitions;
  }

  /**
   * The background check: customers who left YagoutPay's page or closed it
   * before being brought back, and payments that went through after all.
   */
  async function checkOpenCheckouts(
    now = new Date(),
  ): Promise<{ asked: number; changed: Record<string, number> }> {
    const ago = (ms: number) => new Date(now.getTime() - ms);
    const attempts = await prisma.directPendingPayment.findMany({
      where: {
        method: YAGOUT_CHECKOUT_METHOD,
        checkoutUrl: { not: null },
        OR: Object.entries(CHECKS).map(([status, check]) => ({
          status,
          createdAt: { gt: ago(check.forMs) },
          statusCheckedAt: { lte: ago(check.backgroundMs) },
        })),
      },
      select: attemptSelect,
      orderBy: { statusCheckedAt: 'asc' },
      take: BACKGROUND_BATCH,
    });

    let asked = 0;
    const changed: Record<string, number> = {};
    for (const attempt of attempts) {
      const checked = await askIfDue(attempt, CHECKS[attempt.status]!.backgroundMs, now);
      if (checked === 'NO_ANSWER') break;
      if (checked !== 'NOT_ASKED') asked++;
      if (isTransition(checked)) {
        changed[checked.to] = (changed[checked.to] ?? 0) + 1;
        await notify(checked);
      }
    }
    await closeStaleCheckouts({}, now);
    return { asked, changed };
  }

  /**
   * Attempts still waiting past CHECKOUT_IN_FLIGHT_SECONDS: the customer is no
   * longer kept from paying another way. They stay open, and are still asked
   * about, until YagoutPay says how they ended. Returns how many.
   */
  async function closeStaleCheckouts(
    where: { orderId?: string; borrowerId?: string } = {},
    now = new Date(),
  ): Promise<number> {
    const { count } = await prisma.directPendingPayment.updateMany({
      where: {
        ...where,
        method: YAGOUT_CHECKOUT_METHOD,
        status: PushStatus.AWAITING_PIN,
        createdAt: { lt: new Date(now.getTime() - CHECKOUT_IN_FLIGHT_SECONDS * 1000) },
      },
      data: {
        status: PushStatus.PENDING,
        statusDesc:
          'No result from YagoutPay (the customer may have left its page). Check the YagoutPay portal before marking it paid.',
      },
    });
    if (count > 0) {
      console.warn('[yagout-checkout] checkouts without a result in time', {
        count,
        orderId: where.orderId,
      });
    }
    return count;
  }

  // ---------------------------------------------------------------------------
  // The customer's way there and back, and YagoutPay's webhook
  // ---------------------------------------------------------------------------

  async function findAttempt(transactionRef: string) {
    const attempt = await prisma.directPendingPayment.findUnique({
      where: { transactionId: transactionRef },
      select: {
        ...attemptSelect,
        method: true,
        order: { select: { status: true, channel: true, merchant: { select: { name: true } } } },
      },
    });
    return attempt?.method === YAGOUT_CHECKOUT_METHOD ? attempt : null;
  }

  function stateOf(status: string): YagoutCheckoutView['state'] {
    if (status === PushStatus.COMPLETED) return 'PAID';
    if (status === PushStatus.FAILED) return 'FAILED';
    if (status === PushStatus.PROCESSING) return 'REVIEW';
    return 'OPEN';
  }

  /** The attempt as the public pages show it, as YagoutPay last said; null when there is none. */
  async function checkoutView(transactionRef: string): Promise<YagoutCheckoutView | null> {
    let attempt = await findAttempt(transactionRef);
    if (!attempt) return null;
    const checked = await askIfDue(attempt, CHECKS[attempt.status]?.pageMs ?? 0, new Date());
    if (isTransition(checked)) {
      await notify(checked);
      attempt = (await findAttempt(transactionRef)) ?? attempt;
    }

    const state = stateOf(attempt.status);
    const payable =
      attempt.status === PushStatus.AWAITING_PIN &&
      attempt.order.status === 'ON_DELIVERY' &&
      Date.now() - attempt.createdAt.getTime() < CHECKOUT_IN_FLIGHT_SECONDS * 1000;
    return {
      state,
      amount: attempt.amount,
      orderRef: orderRef(attempt.orderId),
      merchantName: attempt.order.merchant?.name ?? '',
      channel: attempt.order.channel,
      orderPath: orderPagePath(attempt.order.channel, attempt.orderId),
      message: state === 'FAILED' ? attempt.statusDesc : null,
      checkoutUrl: payable ? attempt.checkoutUrl : null,
    };
  }

  /**
   * The customer is back from YagoutPay's page. Anyone can open this address, and
   * it says nothing about the payment: it is only a good moment to ask.
   */
  async function handleReturn(transactionRef: string): Promise<{ path: string }> {
    const attempt = await findAttempt(transactionRef);
    if (!attempt) return { path: checkoutResultPath() };
    const checked = await askIfDue(attempt, RETURN_MS, new Date());
    if (isTransition(checked)) await notify(checked);
    return {
      path:
        orderPagePath(attempt.order.channel, attempt.orderId) ??
        checkoutResultPath(attempt.transactionId),
    };
  }

  /**
   * YagoutPay says a payment changed. The signature proves it is YagoutPay; the
   * payment is still settled from its status, not from what the event says.
   */
  async function handleWebhook(delivery: YagoutWebhookDelivery): Promise<YagoutWebhookOutcome> {
    const secret = getYagoutWebhookSecret();
    if (!secret) {
      console.error(
        '[yagout-checkout] webhook refused: YAGOUTPAY_WEBHOOK_SECRET is not configured',
      );
      return 'NOT_SET_UP';
    }
    if (!isYagoutSignature(delivery.rawBody, delivery.signature, secret)) {
      console.warn(
        '[yagout-checkout] SECURITY: webhook refused: not signed with our secret, or old',
      );
      return 'BAD_SIGNATURE';
    }

    const event = readEvent(delivery.rawBody);
    const attempt =
      event?.transactionRef && isCheckoutEvent(event.type)
        ? await findAttempt(event.transactionRef)
        : null;
    if (!event || !attempt) {
      // A test from its portal, another system's payment, or news for an operator (a refund, a dispute).
      console.warn('[yagout-checkout] webhook is about no payment to settle', {
        type: event?.type ?? null,
        transactionRef: event?.transactionRef ?? null,
      });
      return 'IGNORED';
    }

    let status: string = attempt.status;
    if (isUndecided(attempt)) {
      const checked = await ask(attempt);
      if (checked === 'NO_ANSWER' || checked === 'REFUSED') return 'NOT_CONFIRMED';
      if (isTransition(checked)) {
        await notify(checked);
        status = checked.to;
      } else {
        status = (await findAttempt(attempt.transactionId))?.status ?? status;
      }
    }
    // Told of a payment its own status does not show yet: YagoutPay sends the event again.
    return isPaidEvent(event.type) && status in CHECKS ? 'NOT_CONFIRMED' : 'HANDLED';
  }

  return {
    startCheckout,
    refreshOrderCheckouts,
    checkOpenCheckouts,
    closeStaleCheckouts,
    checkoutView,
    handleReturn,
    handleWebhook,
  };
}

export type YagoutCheckoutPaymentsScript = ReturnType<typeof yagoutCheckoutPaymentsScript>;
