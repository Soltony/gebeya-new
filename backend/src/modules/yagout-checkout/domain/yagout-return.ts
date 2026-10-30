/**
 * Reads what YagoutPay sends back when it returns the customer (integration
 * document, section 4A): form fields whose values are encrypted, among them
 * txn_response, thirteen "|"-separated values:
 *
 *   yagout|<me_id>|<order_no>|1.00|ETH|ETB|2025-04-30|09:56:23|<ag_ref>|<pg_ref>|Successful|0|Successful
 *
 * YagoutPay documents no status enquiry and no callback for this flow, so this
 * is the only word on the payment we get, and the customer's browser carries it.
 * The encryption is AES-CBC with no signature: whoever holds a ciphertext can
 * rewrite a block of it without the key, at the price of turning the block
 * before it into garbage. So a success only counts when every value in front of
 * the status reads exactly as YagoutPay writes them, which garbage does not: a
 * rewritten "Failed" cannot pass. Such a result goes to an operator, as does one
 * for less than the order: only an answer that plainly settles the payment does.
 */
import type { PushResult } from '#modules/nib-push/domain/outcome.js';
import { YAGOUT_COUNTRY, YAGOUT_CURRENCY } from './yagout-request.js';

/** Decrypted txn_response (document page 12). */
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
  /**
   * What real returns carry after the message, which the document does not show
   * (seen: "2.01" on a 2.00 payment). Only kept for the payment log.
   */
  extra: string[];
};

export type CheckoutVerdict = {
  /** What the return means for the payment; null when it settles nothing. */
  result: PushResult | null;
  /** What it said, for operators. */
  reason: string;
  /** What YagoutPay charged on top of the order: its fee, when it reports one. */
  fee: number | null;
};

const SUCCESS_STATUSES = ['successful', 'success'];

/** Statuses that say the payment did not happen. Anything unrecognised is not taken as a failure. */
const FAILURE_STATUS =
  /^(failed|failure|fail|declined|rejected|cancell?ed|expired|timeout|timed ?out|unsuccessful|error|aborted)$/i;

const AMOUNT = /^\d{1,8}(\.\d{1,2})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}:\d{2}$/;
const REFERENCE = /^[A-Za-z0-9_-]{6,64}$/;

const FIELDS = 13;

/** The transaction result in a decrypted txn_response, or null when it is not one. */
export function parseTxnResponse(plain: string): YagoutTxnResponse | null {
  const fields = plain.split('|').map((part) => part.trim());
  if (fields.length < FIELDS) return null;
  const at = (index: number) => fields[index] ?? '';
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
    extra: fields.slice(FIELDS),
  };
}

/** Everything in front of the status is as YagoutPay writes it; see the top of this file. */
function readsAsYagoutResult(txn: YagoutTxnResponse): boolean {
  return (
    AMOUNT.test(txn.amount) &&
    txn.country === YAGOUT_COUNTRY &&
    txn.currency === YAGOUT_CURRENCY &&
    DATE.test(txn.txnDate) &&
    TIME.test(txn.txnTime) &&
    REFERENCE.test(txn.agRef) &&
    REFERENCE.test(txn.pgRef)
  );
}

const cents = (amount: number) => Math.round(amount * 100);

function result(
  outcome: PushResult['outcome'],
  txn: YagoutTxnResponse,
  statusDesc: string,
  extra: Partial<PushResult> = {},
): PushResult {
  return {
    outcome,
    transactionRef: txn.orderNo,
    statusDesc,
    cbsReference: null,
    payerAccount: null,
    amount: null,
    ...extra,
  };
}

/** What a return says about the attempt it names, which was for `orderAmount`. */
export function judgeReturn(txn: YagoutTxnResponse, orderAmount: number): CheckoutVerdict {
  const status = txn.status.toLowerCase();
  const said = [txn.status || 'no status', txn.resCode ? `code ${txn.resCode}` : null]
    .filter(Boolean)
    .join(', ');
  const message = txn.resMessage && txn.resMessage !== txn.status ? `: ${txn.resMessage}` : '';

  // The word and the code must agree before money counts as received.
  if (SUCCESS_STATUSES.includes(status) && txn.resCode === '0') {
    if (!readsAsYagoutResult(txn)) {
      const reason = 'YagoutPay reported success, but its result is not in the form it should be.';
      return { result: result('PROCESSING', txn, reason), reason, fee: null };
    }
    const paid = Number(txn.amount);
    const fee = (cents(paid) - cents(orderAmount)) / 100;
    if (fee < 0) {
      const reason = `YagoutPay reported ${txn.amount} paid; ${orderAmount} was requested.`;
      return {
        // Recorded like an FT: one gateway reference settles one payment.
        result: result('PROCESSING', txn, reason, { cbsReference: txn.pgRef, amount: paid }),
        reason,
        fee: null,
      };
    }
    return {
      // Reported as the order amount: what YagoutPay adds on top is its own fee.
      result: result('SUCCESS', txn, txn.resMessage || txn.status, {
        cbsReference: txn.pgRef,
        amount: orderAmount,
      }),
      reason: `YagoutPay reported ${said}${message}.`,
      fee,
    };
  }
  if (FAILURE_STATUS.test(status)) {
    const statusDesc = txn.resMessage || txn.status;
    // YagoutPay references failed transactions too; that is no sign money moved.
    return { result: result('FAILED', txn, statusDesc), reason: statusDesc, fee: null };
  }
  return {
    result: null,
    reason: `YagoutPay reported ${said}${message}, which is not a final result.`,
    fee: null,
  };
}
