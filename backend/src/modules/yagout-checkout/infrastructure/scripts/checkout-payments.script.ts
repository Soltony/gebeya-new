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
  YagoutCheckoutForm,
  YagoutCheckoutView,
  YagoutClientDetails,
  YagoutReturnFields,
} from '#modules/yagout-checkout/application/yagout-checkout.ports.js';
import {
  CHECKOUT_IN_FLIGHT_SECONDS,
  checkoutPath,
  checkoutResultPath,
  YAGOUT_CHECKOUT_METHOD,
} from '#modules/yagout-checkout/domain/checkout.js';
import {
  buildHostedRequest,
  formatCheckoutAmount,
  formatCustomerPhone,
  YAGOUT_COUNTRY,
  YAGOUT_CURRENCY,
} from '#modules/yagout-checkout/domain/yagout-request.js';
import {
  judgeReturn,
  parseTxnResponse,
  type CheckoutVerdict,
  type YagoutTxnResponse,
} from '#modules/yagout-checkout/domain/yagout-return.js';
import {
  decryptYagout,
  encryptYagout,
  yagoutHash,
  YagoutCryptoError,
} from '#modules/yagout-checkout/infrastructure/yagout-crypto.js';
import {
  YagoutCheckoutConfigError,
  yagoutCheckoutConfigScript,
  type YagoutCheckoutConfig,
} from './config.script.js';

/**
 * YagoutPay checkout for direct orders, per the integration document's
 * Aggregator Hosted flow (section 4A): the customer pays on YagoutPay's page.
 *
 * YagoutPay takes the request only as a form the customer's own browser posts
 * from a domain registered with it, so starting a payment just records the
 * attempt (a DirectPendingPayment row, method YAGOUT_CHECKOUT), and our hand-off
 * page posts the form. When the customer is done, YagoutPay's page posts the
 * encrypted result to our return URL. There is no callback and no status
 * enquiry, so a customer who closes the page leaves no result at all.
 *
 *   AWAITING_PIN ──return──► COMPLETED | FAILED | PROCESSING
 *        └──── no result ──► PENDING (an operator checks YagoutPay's portal)
 *
 * Results settle exactly like an NIB push (pushPaymentsScript.applyPushOutcome):
 * order delivered, stock committed, duplicates flagged, customer told. While an
 * attempt may still be paid (CHECKOUT_IN_FLIGHT_SECONDS) no other payment is
 * started for the order.
 */

const INTEGRATION = 'YAGOUTPAY_CHECKOUT';

const STATUS_DESC_MAX = 500;

const CHECK_PORTAL = 'Check the YagoutPay portal before marking it paid.';

/** The encrypted fields of a return, besides txn_response (kept for reconciliation). */
const DETAIL_SECTIONS = ['pg_details', 'txn_details', 'other_details', 'fraud_details'] as const;

export type StartCheckoutInput = {
  orderId: string;
  borrowerId: string;
  merchantId: string;
  amount: number;
  /** 251XXXXXXXXX; goes to YagoutPay with the request. */
  customerPhone: string;
  request?: YagoutClientDetails;
};

export type StartCheckoutResult = {
  status: 'AWAITING_PIN';
  transactionRef: string;
  /** The hand-off page that takes the customer to YagoutPay. */
  checkoutUrl: string;
};

type FormInput = { transactionRef: string; amount: number; customerPhone: string };

/** The order page of a web shop order; Telegram customers have none to land on. */
function orderPagePath(channel: string, orderId: string): string | null {
  return channel === WEB_CHANNEL ? `/store/orders/${orderId}` : null;
}

/** Phone numbers are masked in logs: 2519****6017. */
function mask(value: string): string {
  return value.length <= 8 ? '****' : `${value.slice(0, 4)}****${value.slice(-4)}`;
}

/** YagoutPay checkout payments: start one, show it, record its return, close lost ones. */
export function yagoutCheckoutPaymentsScript(deps: ScriptDeps) {
  const {
    prisma,
    createAuditLog,
    newAuditCorrelationId,
    auditExternalApiRequest,
    auditExternalApiResponse,
    console,
  } = deps;
  const { getYagoutCheckoutConfig } = yagoutCheckoutConfigScript(deps);
  const { applyPushOutcome, newTransactionRef } = pushPaymentsScript(deps);
  const { notifyPaymentUpdate } = customerNotificationsScript(deps);

  function clip(value: string): string {
    return value.slice(0, STATUS_DESC_MAX);
  }

  /**
   * The form for an attempt. Encryption with YagoutPay's fixed IV is
   * deterministic, so the same attempt always gives the same form, and the
   * hand-off page can build it when it is opened.
   */
  function buildForm(config: YagoutCheckoutConfig, input: FormInput): YagoutCheckoutForm {
    const amount = formatCheckoutAmount(input.amount);
    const plain = buildHostedRequest({
      aggregatorId: config.aggregatorId,
      merchantId: config.merchantId,
      orderNo: input.transactionRef,
      amount,
      successUrl: config.successUrl,
      failureUrl: config.failureUrl,
      emailId: config.customerEmail,
      mobileNo: formatCustomerPhone(input.customerPhone, config.phoneFormat),
    });
    return {
      postUrl: config.postUrl,
      fields: {
        me_id: config.merchantId,
        merchant_request: encryptYagout(plain, config.encryptionKey),
        hash: yagoutHash(
          {
            meId: config.merchantId,
            orderNo: input.transactionRef,
            amount,
            country: YAGOUT_COUNTRY,
            currency: YAGOUT_CURRENCY,
          },
          config.encryptionKey,
        ),
      },
    };
  }

  /**
   * Records a payment attempt for `amount`, for the customer to pay on
   * YagoutPay's page. Throws YagoutCheckoutConfigError, YagoutCryptoError or
   * YagoutRequestError before anything is recorded when it cannot be made.
   */
  async function startCheckout(input: StartCheckoutInput): Promise<StartCheckoutResult> {
    const config = getYagoutCheckoutConfig();
    const transactionRef = newTransactionRef();
    const amount = Math.round(input.amount * 100) / 100;
    // Built before anything is recorded, so a request that cannot be made leaves nothing behind.
    buildForm(config, { transactionRef, amount, customerPhone: input.customerPhone });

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
        amount,
        merchantId: input.merchantId,
        customerPhone: mask(input.customerPhone),
      },
    });
    await auditExternalApiRequest(
      {
        actorId: input.borrowerId,
        ipAddress: input.request?.ipAddress,
        userAgent: input.request?.userAgent,
        integration: INTEGRATION,
        entity: 'ORDER',
        entityId: input.orderId,
        correlationId: newAuditCorrelationId(),
      },
      {
        method: 'POST',
        url: config.postUrl,
        body: {
          meId: config.merchantId,
          orderNo: transactionRef,
          amount,
          mobileNo: mask(input.customerPhone),
          successUrl: config.successUrl,
          failureUrl: config.failureUrl,
        },
      },
    ).catch(() => null);

    return { status: 'AWAITING_PIN', transactionRef, checkoutUrl: checkoutPath(transactionRef) };
  }

  function stateOf(status: string): YagoutCheckoutView['state'] {
    if (status === PushStatus.COMPLETED) return 'PAID';
    if (status === PushStatus.FAILED) return 'FAILED';
    if (status === PushStatus.PROCESSING) return 'REVIEW';
    return 'OPEN';
  }

  /** The attempt as the public hand-off and result pages show it; null when there is none. */
  async function checkoutView(transactionRef: string): Promise<YagoutCheckoutView | null> {
    const attempt = await prisma.directPendingPayment.findUnique({
      where: { transactionId: transactionRef },
      select: {
        transactionId: true,
        orderId: true,
        amount: true,
        status: true,
        statusDesc: true,
        method: true,
        customerPhone: true,
        createdAt: true,
        order: { select: { status: true, channel: true, merchant: { select: { name: true } } } },
      },
    });
    if (attempt?.method !== YAGOUT_CHECKOUT_METHOD) return null;

    const state = stateOf(attempt.status);
    const merchantName = attempt.order.merchant?.name ?? '';
    const channel = attempt.order.channel ?? '';
    const payable =
      attempt.status === PushStatus.AWAITING_PIN &&
      attempt.order.status === 'ON_DELIVERY' &&
      Date.now() - attempt.createdAt.getTime() < CHECKOUT_IN_FLIGHT_SECONDS * 1000;

    let form: YagoutCheckoutForm | null = null;
    if (payable && attempt.customerPhone) {
      try {
        form = buildForm(getYagoutCheckoutConfig(), {
          transactionRef,
          amount: attempt.amount,
          customerPhone: attempt.customerPhone,
        });
      } catch (error) {
        // The settings changed since the attempt started: the page says it cannot go on.
        console.error('[yagout-checkout] could not build the checkout form', {
          transactionRef,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return {
      state,
      amount: attempt.amount,
      orderRef: orderRef(attempt.orderId),
      merchantName,
      channel,
      orderPath: orderPagePath(channel, attempt.orderId),
      message: state === 'FAILED' ? attempt.statusDesc : null,
      form,
    };
  }

  /** Opens every encrypted section a return carries, for the payment log. */
  function openSections(fields: YagoutReturnFields, key: string): Record<string, string> {
    const sections: Record<string, string> = {};
    for (const name of DETAIL_SECTIONS) {
      const encrypted = fields[name];
      if (!encrypted) continue;
      try {
        sections[name] = decryptYagout(encrypted, key);
      } catch {
        // Supplementary detail: it must not stop an outcome that did authenticate.
      }
    }
    return sections;
  }

  /**
   * A return from YagoutPay's page, posted by the customer's browser, so anyone
   * can post here: nothing counts until it decrypts with our key and names our
   * merchant and an attempt of ours. Every path ends in a page, the same one for
   * anything unusable, so an attacker learns nothing from which check failed.
   */
  async function handleReturn(
    fields: YagoutReturnFields,
    client: YagoutClientDetails = {},
  ): Promise<{ path: string }> {
    let config: YagoutCheckoutConfig;
    try {
      config = getYagoutCheckoutConfig();
    } catch (error) {
      if (!(error instanceof YagoutCheckoutConfigError)) throw error;
      console.error('[yagout-checkout] return ignored: the configuration is invalid', {
        error: error.message,
      });
      return { path: checkoutResultPath() };
    }

    let txn: YagoutTxnResponse | null = null;
    try {
      txn = parseTxnResponse(decryptYagout(fields.txn_response ?? '', config.encryptionKey));
    } catch (error) {
      if (!(error instanceof YagoutCryptoError)) throw error;
    }
    if (txn?.meId !== config.merchantId || txn.agId !== config.aggregatorId) {
      console.warn('[yagout-checkout] return ignored: not a result for our merchant', {
        outcome: fields.outcome,
        decrypted: txn !== null,
        ip: client.ipAddress,
      });
      return { path: checkoutResultPath() };
    }

    const attempt = await prisma.directPendingPayment.findUnique({
      where: { transactionId: txn.orderNo },
      select: {
        id: true,
        transactionId: true,
        orderId: true,
        borrowerId: true,
        amount: true,
        method: true,
        order: { select: { channel: true } },
      },
    });
    if (attempt?.method !== YAGOUT_CHECKOUT_METHOD) {
      console.warn('[yagout-checkout] return ignored: no such attempt', {
        transactionRef: txn.orderNo,
        ip: client.ipAddress,
      });
      return { path: checkoutResultPath() };
    }

    const verdict = judgeReturn(txn, attempt.amount);
    const sections = { txn_response: txn, ...openSections(fields, config.encryptionKey) };
    await auditExternalApiResponse(
      {
        actorId: attempt.borrowerId,
        ipAddress: client.ipAddress,
        userAgent: client.userAgent,
        integration: INTEGRATION,
        entity: 'ORDER',
        entityId: attempt.orderId,
        correlationId: newAuditCorrelationId(),
      },
      { status: 200, body: { outcome: fields.outcome, ...sections } },
    ).catch(() => null);
    await logReturn(attempt.transactionId, fields.outcome, txn, verdict, sections);

    if (verdict.result) {
      const transition = await applyPushOutcome(attempt.id, verdict.result, 'RESPONSE');
      console.log('[yagout-checkout] return recorded', {
        transactionRef: attempt.transactionId,
        outcome: verdict.result.outcome,
        changed: transition ? `${transition.from} -> ${transition.to}` : 'no change',
      });
      if (transition) await notify(transition);
    } else {
      await leaveOpen(attempt.id, attempt.transactionId, `${verdict.reason} ${CHECK_PORTAL}`);
    }

    return {
      path:
        orderPagePath(attempt.order.channel, attempt.orderId) ??
        checkoutResultPath(attempt.transactionId),
    };
  }

  async function notify(transition: PushTransition): Promise<void> {
    try {
      await notifyPaymentUpdate(transition);
    } catch (error) {
      // The payment is recorded; a failed notice must not fail the customer's return.
      console.error('[yagout-checkout] could not notify the customer', {
        transactionRef: transition.transactionRef,
        error: String(error),
      });
    }
  }

  /** No result to act on: the money question stays open for an operator (and the customer may pay again). */
  async function leaveOpen(attemptId: string, transactionRef: string, reason: string) {
    await prisma.directPendingPayment.updateMany({
      where: { id: attemptId, status: PushStatus.AWAITING_PIN },
      data: { status: PushStatus.PENDING, statusDesc: clip(reason) },
    });
    console.warn('[yagout-checkout] return without a result; the payment stays open', {
      transactionRef,
      reason,
    });
  }

  /** Keeps YagoutPay's return in PaymentTransaction, as NIB callbacks are kept. */
  async function logReturn(
    transactionRef: string,
    outcome: string,
    txn: YagoutTxnResponse,
    verdict: CheckoutVerdict,
    sections: Record<string, unknown>,
  ) {
    try {
      const payload = JSON.stringify({
        outcome: verdict.result?.outcome ?? 'NO_RESULT',
        reason: verdict.reason,
        // What the customer paid per YagoutPay, and what of it is YagoutPay's fee.
        gatewayAmount: txn.amount,
        fee: verdict.fee,
        returnedTo: outcome,
        sections,
      });
      const txnRef = txn.pgRef || txn.agRef || null;
      const status = verdict.result ? 'PROCESSED' : 'RECEIVED';
      await prisma.paymentTransaction.upsert({
        where: { transactionId: transactionRef },
        create: { transactionId: transactionRef, txnRef, paymentType: 'DIRECT', status, payload },
        update: { txnRef, status, payload },
      });
    } catch (error) {
      console.error('[yagout-checkout] failed to log the return', {
        transactionRef,
        error: String(error),
      });
    }
  }

  /**
   * Attempts still waiting past CHECKOUT_IN_FLIGHT_SECONDS lost their result:
   * the customer left YagoutPay's page, or closed it before being brought back.
   * They stay open without a result. Returns how many.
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
        statusDesc: `No result from YagoutPay was recorded (the customer may have left its page). ${CHECK_PORTAL}`,
      },
    });
    if (count > 0) {
      console.warn('[yagout-checkout] checkouts closed without a result', {
        count,
        orderId: where.orderId,
      });
    }
    return count;
  }

  return { startCheckout, checkoutView, handleReturn, closeStaleCheckouts };
}

export type YagoutCheckoutPaymentsScript = ReturnType<typeof yagoutCheckoutPaymentsScript>;
