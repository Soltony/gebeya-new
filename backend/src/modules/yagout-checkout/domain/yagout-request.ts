/**
 * The YagoutPay Aggregator Hosted request (integration document, section 4A):
 * nine sections joined with "~", each section's fields joined with "|". Only
 * position identifies a field, so a section of the wrong width, or a value
 * holding either character, is misread by the gateway rather than refused. The
 * widths are the document's example:
 *
 *   yagout|<me_id>|<order_no>|<amount>|ETH|ETB|SALE|<success>|<failure>|WEB~|||~||||~||||Y~||||~||||||~||~~||||
 */

export const YAGOUT_COUNTRY = 'ETH';
export const YAGOUT_CURRENCY = 'ETB';
/** Static per the document. */
export const YAGOUT_TXN_TYPE = 'SALE';
/** "WEB" for website payments; the Mini App's customers pay in a browser too. */
export const YAGOUT_CHANNEL = 'WEB';

/** How YagoutPay gets mobile_no: 09XXXXXXXX (as its page shows it), 9XXXXXXXX or 2519XXXXXXXX. */
export const CUSTOMER_PHONE_FORMATS = ['local', 'national', 'international'] as const;
export type CustomerPhoneFormat = (typeof CUSTOMER_PHONE_FORMATS)[number];

/** The request cannot be built from this input (it is never sent). */
export class YagoutRequestError extends Error {}

export type HostedRequestInput = {
  aggregatorId: string;
  /** me_id, issued by YagoutPay. */
  merchantId: string;
  /** Our reference for this request: unique, letters and digits only. */
  orderNo: string;
  /** From formatCheckoutAmount: the hash has to cover this very text. */
  amount: string;
  /** Where YagoutPay posts the result. */
  successUrl: string;
  failureUrl: string;
  /** Mandatory for YagoutPay. */
  emailId: string;
  /** Mandatory for YagoutPay; from formatCustomerPhone. */
  mobileNo: string;
};

const ORDER_NO = /^[A-Za-z0-9]{1,70}$/;

/** Numeric(10,2): at most 8 digits before the point. */
const MAX_AMOUNT = 99_999_999.99;

/** Two decimals, as the document's examples: "1" against a hash over "1.00" is refused. */
export function formatCheckoutAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) {
    throw new YagoutRequestError(`Amount ${amount} cannot be paid through YagoutPay.`);
  }
  return amount.toFixed(2);
}

/** A 251XXXXXXXXX customer phone (or 09…/9…) as YagoutPay expects it. */
export function formatCustomerPhone(phone: string, format: CustomerPhoneFormat): string {
  const digits = phone.replace(/\D/g, '');
  let national: string | null = null;
  if (digits.length === 12 && digits.startsWith('251')) national = digits.slice(3);
  else if (digits.length === 10 && digits.startsWith('0')) national = digits.slice(1);
  else if (digits.length === 9) national = digits;
  // Ethio Telecom (9…) and Safaricom (7…) mobile numbers.
  if (!national || !/^[79]\d{8}$/.test(national)) {
    throw new YagoutRequestError('The phone number is not an Ethiopian mobile number.');
  }
  if (format === 'national') return national;
  if (format === 'international') return `251${national}`;
  return `0${national}`;
}

function section(fields: string[]): string {
  return fields
    .map((field) => {
      if (/[|~]/.test(field)) {
        throw new YagoutRequestError(`"${field}" holds a character that delimits the request.`);
      }
      return field;
    })
    .join('|');
}

/** The plain request, which becomes merchant_request once encrypted. */
export function buildHostedRequest(input: HostedRequestInput): string {
  if (!ORDER_NO.test(input.orderNo)) {
    throw new YagoutRequestError('orderNo must be 1-70 letters and digits.');
  }
  if (!input.emailId || !input.mobileNo) {
    throw new YagoutRequestError('YagoutPay requires both an e-mail and a phone number.');
  }

  return [
    section([
      input.aggregatorId,
      input.merchantId,
      input.orderNo,
      input.amount,
      YAGOUT_COUNTRY,
      YAGOUT_CURRENCY,
      YAGOUT_TXN_TYPE,
      input.successUrl,
      input.failureUrl,
      YAGOUT_CHANNEL,
    ]),
    // pg_details and card_details stay blank: the customer chooses on YagoutPay's page.
    section(['', '', '', '']),
    section(['', '', '', '', '']),
    // cust_name, email_id, mobile_no, unique_id, is_logged_in: customers pay from a verified session.
    section(['', input.emailId, input.mobileNo, '', 'Y']),
    section(['', '', '', '', '']), // bill_details
    section(['', '', '', '', '', '', '']), // ship_details
    section(['', '', '']), // item_details
    section(['']), // upi_details
    section(['', '', '', '', '']), // other_details
  ].join('~');
}
