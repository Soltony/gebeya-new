import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { PushResult } from '#modules/nib-push/domain/outcome.js';
import {
  PushStatus,
  pushPaymentsScript,
  type PushTransition,
} from '#modules/nib-push/infrastructure/scripts/push-payments.script.js';
import { customerNotificationsScript } from '#modules/storefront/infrastructure/scripts/customer-notifications.script.js';
import {
  WALLET_REQUEST_IN_FLIGHT_SECONDS,
  YAGOUT_PUSH_METHOD,
} from '#modules/yagout-push/domain/wallets.js';
import {
  buildWalletPushRequest,
  formatWalletPhone,
  type WalletPushRequest,
} from '#modules/yagout-push/domain/yagout-request.js';
import {
  judgeWalletPushAnswer,
  type WalletPushVerdict,
} from '#modules/yagout-push/domain/yagout-response.js';
import { decryptYagout, encryptYagout } from '#modules/yagout-push/infrastructure/yagout-crypto.js';
import {
  YagoutPushNetworkError,
  yagoutPushClientScript,
  type YagoutAnswer,
} from './client.script.js';
import {
  YagoutPushConfigError,
  yagoutPushConfigScript,
  type YagoutPushConfig,
} from './config.script.js';

/**
 * YagoutPay wallet push payments (telebirr, M-PESA, CBE Birr, Kacha) for
 * direct orders, per the integration document's API Integration (section 4B).
 *
 * One POST sends the payment request to the customer's wallet, and the answer
 * comes back on that same request once they approve or decline it on their
 * phone: there is no callback and no status enquiry. So the request carries
 * on after the customer's own call has returned, and each attempt is a
 * DirectPendingPayment row (method YAGOUT_PUSH) settled exactly like an NIB
 * push (pushPaymentsScript.applyPushOutcome): order delivered, stock
 * committed, duplicates flagged, customer told.
 *
 *   AWAITING_PIN ──answer──► COMPLETED | FAILED
 *        └──── no usable answer ──► PENDING (an operator checks YagoutPay's portal)
 *
 * While a request may still be waiting for the customer
 * (WALLET_REQUEST_IN_FLIGHT_SECONDS) no other payment is started for the order.
 */

const INTEGRATION = 'YAGOUTPAY_WALLET_PUSH';

const STATUS_DESC_MAX = 500;

const CHECK_PORTAL = 'Check the YagoutPay portal before marking it paid.';

const UNREACHABLE = 'The payment service could not be reached. Please try again.';

export type StartWalletPushInput = {
  orderId: string;
  borrowerId: string;
  merchantId: string;
  amount: number;
  /** 251XXXXXXXXX; the wallet registered to it receives the request. */
  customerPhone: string;
  /** wallet_type: one of the configured wallets, e.g. "telebirr". */
  wallet: string;
  merchantName: string;
  /** e.g. "Order #UMU9VF". */
  description: string;
  /** TELEGRAM or WEB. */
  channel: string;
  request?: { ipAddress?: string; userAgent?: string };
};

export type StartWalletPushResult = {
  /** The request is on its way to the customer's wallet. */
  status: 'AWAITING_PIN';
  transactionRef: string;
  /** Resolves once YagoutPay's answer (or its absence) is recorded; never rejects. */
  settled: Promise<PushTransition | null>;
};

type Sending = {
  attemptId: string;
  transactionRef: string;
  input: StartWalletPushInput;
  config: YagoutPushConfig;
  request: WalletPushRequest;
  merchantRequest: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Phone numbers are masked in logs: 2519****6017. */
function mask(value: string): string {
  return value.length <= 8 ? '****' : `${value.slice(0, 4)}****${value.slice(-4)}`;
}

/** The decrypted response is JSON; anything else is kept as text. */
function parseDecrypted(plain: string): unknown {
  try {
    return JSON.parse(plain);
  } catch {
    return plain;
  }
}

/** YagoutPay wallet push payments: start one, record its answer, close lost requests. */
export function yagoutWalletPaymentsScript(deps: ScriptDeps) {
  const {
    prisma,
    createAuditLog,
    newAuditCorrelationId,
    auditExternalApiRequest,
    auditExternalApiResponse,
    auditExternalApiError,
    console,
  } = deps;
  const { getYagoutPushConfig } = yagoutPushConfigScript(deps);
  const { postWalletPush } = yagoutPushClientScript(deps);
  const { applyPushOutcome, newTransactionRef } = pushPaymentsScript(deps);
  const { notifyPaymentUpdate } = customerNotificationsScript(deps);

  function clip(value: string): string {
    return value.slice(0, STATUS_DESC_MAX);
  }

  /** The request as audited: the phone masked. */
  function audited(request: WalletPushRequest): WalletPushRequest {
    return {
      ...request,
      cust_details: {
        ...request.cust_details,
        mobileNumber: mask(request.cust_details.mobileNumber),
      },
    };
  }

  /**
   * Sends a payment request for `amount` to the customer's wallet. Throws
   * YagoutPushConfigError, YagoutCryptoError or YagoutRequestError before
   * anything is recorded when the request cannot be made.
   */
  async function startWalletPayment(input: StartWalletPushInput): Promise<StartWalletPushResult> {
    const config = getYagoutPushConfig();
    if (!config.wallets.includes(input.wallet)) {
      throw new YagoutPushConfigError(
        `Wallet "${input.wallet}" is not enabled (YAGOUTPAY_WALLETS).`,
      );
    }
    const transactionRef = newTransactionRef();
    const amount = Math.round(input.amount * 100) / 100;
    const request = buildWalletPushRequest({
      aggregatorId: config.aggregatorId,
      merchantId: config.merchantId,
      orderNo: transactionRef,
      amount,
      pgId: config.pgId,
      paymode: config.paymode,
      schemeId: config.schemeId,
      wallet: input.wallet,
      mobileNumber: formatWalletPhone(input.customerPhone, config.phoneFormat),
      emailId: config.customerEmail,
      notes: [input.description, input.merchantName, input.channel],
    });
    // Encrypted before anything is recorded, so a key that cannot be used leaves nothing behind.
    const merchantRequest = encryptYagout(JSON.stringify(request), config.encryptionKey);

    const { id: attemptId } = await prisma.directPendingPayment.create({
      data: {
        transactionId: transactionRef,
        orderId: input.orderId,
        borrowerId: input.borrowerId,
        merchantId: input.merchantId,
        amount,
        status: PushStatus.AWAITING_PIN,
        method: YAGOUT_PUSH_METHOD,
        walletType: input.wallet,
        customerPhone: input.customerPhone,
      },
      select: { id: true },
    });

    await createAuditLog({
      actorId: input.borrowerId,
      action: 'DIRECT_PAYMENT_PUSH_REQUEST',
      entity: 'ORDER',
      entityId: input.orderId,
      details: {
        method: YAGOUT_PUSH_METHOD,
        wallet: input.wallet,
        transactionRef,
        amount,
        merchantId: input.merchantId,
        customerPhone: mask(input.customerPhone),
      },
    });

    const settled = sendAndSettle({
      attemptId,
      transactionRef,
      input,
      config,
      request,
      merchantRequest,
    }).catch((error: unknown) => {
      // The attempt stays waiting and is closed as interrupted later.
      console.error('[yagout-push] recording the answer failed', {
        transactionRef,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    });
    return { status: 'AWAITING_PIN', transactionRef, settled };
  }

  async function sendAndSettle(s: Sending): Promise<PushTransition | null> {
    const base = {
      actorId: s.input.borrowerId,
      ipAddress: s.input.request?.ipAddress,
      userAgent: s.input.request?.userAgent,
      integration: INTEGRATION,
      entity: 'ORDER',
      entityId: s.input.orderId,
      correlationId: newAuditCorrelationId(),
    };
    const auditedRequest = {
      method: 'POST',
      url: s.config.apiUrl,
      body: { merchantId: s.config.merchantId, merchantRequest: audited(s.request) },
    };
    await auditExternalApiRequest(base, auditedRequest).catch(() => null);

    const startedAt = Date.now();
    let answer: YagoutAnswer;
    try {
      answer = await postWalletPush(s.config, s.merchantRequest);
    } catch (error) {
      if (!(error instanceof YagoutPushNetworkError)) throw error;
      await auditExternalApiError(base, error, {
        durationMs: Date.now() - startedAt,
        request: auditedRequest,
      }).catch(() => null);
      console.error('[yagout-push] the payment request got no answer', {
        transactionRef: s.transactionRef,
        delivered: error.delivered,
        error: error.message,
      });
      // Never sent, so no wallet was asked: the customer can simply try again.
      if (!error.delivered) return settle(s, failure(UNREACHABLE));
      return leaveOpen(s, `No answer from YagoutPay (${error.message}). ${CHECK_PORTAL}`);
    }

    const verdict = judgeWalletPushAnswer(
      { httpStatus: answer.status, body: answer.body },
      (encrypted) => parseDecrypted(decryptYagout(encrypted, s.config.encryptionKey)),
      { orderNo: s.transactionRef, merchantId: s.config.merchantId },
    );
    await auditExternalApiResponse(base, {
      status: answer.status,
      body: verdict.decrypted ?? answer.body,
      durationMs: answer.durationMs,
    }).catch(() => null);
    await logAnswer(s.transactionRef, answer, verdict);

    if (verdict.result) return settle(s, verdict.result);
    return leaveOpen(s, `${verdict.reason} ${CHECK_PORTAL}`);
  }

  function failure(statusDesc: string): PushResult {
    return {
      outcome: 'FAILED',
      transactionRef: null,
      statusDesc,
      cbsReference: null,
      payerAccount: null,
      amount: null,
    };
  }

  async function settle(s: Sending, result: PushResult): Promise<PushTransition | null> {
    const transition = await applyPushOutcome(s.attemptId, result, 'RESPONSE');
    console.log('[yagout-push] answer recorded', {
      transactionRef: s.transactionRef,
      outcome: result.outcome,
      changed: transition ? `${transition.from} -> ${transition.to}` : 'no change',
    });
    if (transition) await notifyPaymentUpdate(transition);
    return transition;
  }

  /** No usable answer: the money question stays open for an operator (and the customer may pay again). */
  async function leaveOpen(s: Sending, reason: string): Promise<null> {
    await prisma.directPendingPayment.updateMany({
      where: { id: s.attemptId, status: PushStatus.AWAITING_PIN },
      data: { status: PushStatus.PENDING, statusDesc: clip(reason) },
    });
    console.warn('[yagout-push] wallet payment without a result; it stays open', {
      transactionRef: s.transactionRef,
      orderId: s.input.orderId,
      reason,
    });
    return null;
  }

  /** Keeps YagoutPay's answer in PaymentTransaction, as NIB callbacks are kept. */
  async function logAnswer(
    transactionRef: string,
    answer: YagoutAnswer,
    verdict: WalletPushVerdict,
  ) {
    try {
      const envelope = isRecord(answer.body)
        ? { status: answer.body.status, statusMessage: answer.body.statusMessage }
        : { text: typeof answer.body === 'string' ? answer.body.slice(0, 500) : null };
      const payload = JSON.stringify({
        httpStatus: answer.status,
        envelope,
        response: verdict.decrypted,
        outcome: verdict.result?.outcome ?? 'NO_RESULT',
        reason: verdict.reason,
      });
      const txnRef = verdict.txn?.pgRef || verdict.txn?.agRef || null;
      const status = verdict.result ? 'PROCESSED' : 'RECEIVED';
      await prisma.paymentTransaction.upsert({
        where: { transactionId: transactionRef },
        create: { transactionId: transactionRef, txnRef, paymentType: 'DIRECT', status, payload },
        update: { txnRef, status, payload },
      });
    } catch (error) {
      console.error('[yagout-push] failed to log the answer', {
        transactionRef,
        error: String(error),
      });
    }
  }

  /**
   * Requests still marked as waiting past WALLET_REQUEST_IN_FLIGHT_SECONDS lost
   * their answer (the process waiting for it stopped). They stay open without
   * a result, like a request YagoutPay did not answer. Returns how many.
   */
  async function closeStaleWalletRequests(
    where: { orderId?: string; borrowerId?: string } = {},
    now = new Date(),
  ): Promise<number> {
    const { count } = await prisma.directPendingPayment.updateMany({
      where: {
        ...where,
        method: YAGOUT_PUSH_METHOD,
        status: PushStatus.AWAITING_PIN,
        createdAt: { lt: new Date(now.getTime() - WALLET_REQUEST_IN_FLIGHT_SECONDS * 1000) },
      },
      data: {
        status: PushStatus.PENDING,
        statusDesc: `No answer from YagoutPay was recorded (the request was interrupted). ${CHECK_PORTAL}`,
      },
    });
    if (count > 0) {
      console.warn('[yagout-push] wallet requests closed without an answer', {
        count,
        orderId: where.orderId,
      });
    }
    return count;
  }

  return { startWalletPayment, closeStaleWalletRequests };
}

export type YagoutWalletPaymentsScript = ReturnType<typeof yagoutWalletPaymentsScript>;
