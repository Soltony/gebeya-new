/**
 * The YagoutPay API Integration request (integration document, section 4B):
 * one JSON document of eight sections, encrypted whole into
 * `merchantRequest`. Unlike the hosted checkout there is no hash and no
 * "|"-framing, so the field names are the contract. They are spelled exactly
 * as the document's example prints them, including "sucessUrl", "pg_Id" and
 * "scheme_Id".
 */

export const YAGOUT_COUNTRY = 'ETH';
export const YAGOUT_CURRENCY = 'ETB';
/** Static per the document. */
export const YAGOUT_TXN_TYPE = 'SALE';
/** The channel of the document's API example (its table lists only the hosted WEB and MOBILE). */
export const YAGOUT_API_CHANNEL = 'API';

/** How YagoutPay expects mobileNumber: 9XXXXXXXX (the document's example), 09XXXXXXXX or 2519XXXXXXXX. */
export const WALLET_PHONE_FORMATS = ['national', 'local', 'international'] as const;
export type WalletPhoneFormat = (typeof WALLET_PHONE_FORMATS)[number];

/** The request cannot be built from this input (it is never sent). */
export class YagoutRequestError extends Error {}

export type WalletPushRequestInput = {
  aggregatorId: string;
  /** me_id, issued by YagoutPay. */
  merchantId: string;
  /** Our reference for this request: unique, letters and digits only. */
  orderNo: string;
  amount: number;
  /** pg_details values YagoutPay assigns. */
  pgId: string;
  paymode: string;
  schemeId: string;
  /** wallet_type, e.g. "telebirr". */
  wallet: string;
  /** Already in the format YagoutPay expects (formatWalletPhone). */
  mobileNumber: string;
  emailId: string;
  /** Free text for udf1, udf2, ... — order, merchant — shown with the transaction at YagoutPay. */
  notes?: Array<string | null | undefined>;
};

export type WalletPushRequest = {
  card_details: {
    cardNumber: string;
    expiryMonth: string;
    expiryYear: string;
    cvv: string;
    cardName: string;
  };
  other_details: Record<`udf${1 | 2 | 3 | 4 | 5 | 6 | 7}`, string>;
  ship_details: {
    shipAddress: string;
    shipCity: string;
    shipState: string;
    shipCountry: string;
    shipZip: string;
    shipDays: string;
    addressCount: string;
  };
  txn_details: {
    agId: string;
    meId: string;
    orderNo: string;
    amount: string;
    country: string;
    currency: string;
    transactionType: string;
    sucessUrl: string;
    failureUrl: string;
    channel: string;
  };
  item_details: { itemCount: string; itemValue: string; itemCategory: string };
  cust_details: {
    customerName: string;
    emailId: string;
    mobileNumber: string;
    uniqueId: string;
    isLoggedIn: string;
  };
  pg_details: { pg_Id: string; paymode: string; scheme_Id: string; wallet_type: string };
  bill_details: {
    billAddress: string;
    billCity: string;
    billState: string;
    billCountry: string;
    billZip: string;
  };
};

const ORDER_NO = /^[A-Za-z0-9]{1,70}$/;

/** Numeric(10,2): at most 8 digits before the point. */
const MAX_AMOUNT = 99_999_999.99;

/** The characters the document allows in udf fields; anything else becomes a space. */
const UDF_DISALLOWED = /[^A-Za-z0-9#,()/.\- ]+/g;

const UDF_MAX = 100;

function udf(text: string | null | undefined): string {
  return (text ?? '').replace(UDF_DISALLOWED, ' ').replace(/\s+/g, ' ').trim().slice(0, UDF_MAX);
}

/** A 251XXXXXXXXX borrower phone (or 09…/9…) as YagoutPay expects it. */
export function formatWalletPhone(phone: string, format: WalletPhoneFormat): string {
  const digits = phone.replace(/\D/g, '');
  let national: string | null = null;
  if (digits.length === 12 && digits.startsWith('251')) national = digits.slice(3);
  else if (digits.length === 10 && digits.startsWith('0')) national = digits.slice(1);
  else if (digits.length === 9) national = digits;
  // Ethio Telecom (9…) and Safaricom (7…) mobile numbers.
  if (!national || !/^[79]\d{8}$/.test(national)) {
    throw new YagoutRequestError('The phone number is not an Ethiopian mobile number.');
  }
  if (format === 'local') return `0${national}`;
  if (format === 'international') return `251${national}`;
  return national;
}

/** The plain request, in the document's section and field order. */
export function buildWalletPushRequest(input: WalletPushRequestInput): WalletPushRequest {
  if (!ORDER_NO.test(input.orderNo)) {
    throw new YagoutRequestError('orderNo must be 1-70 letters and digits.');
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0 || input.amount > MAX_AMOUNT) {
    throw new YagoutRequestError(`Amount ${input.amount} cannot be paid through YagoutPay.`);
  }
  const notes = (input.notes ?? []).map(udf);
  const note = (index: number) => notes[index] ?? '';

  return {
    card_details: { cardNumber: '', expiryMonth: '', expiryYear: '', cvv: '', cardName: '' },
    other_details: {
      udf1: note(0),
      udf2: note(1),
      udf3: note(2),
      udf4: note(3),
      udf5: note(4),
      udf6: '',
      udf7: '',
    },
    ship_details: {
      shipAddress: '',
      shipCity: '',
      shipState: '',
      shipCountry: '',
      shipZip: '',
      shipDays: '',
      addressCount: '',
    },
    txn_details: {
      agId: input.aggregatorId,
      meId: input.merchantId,
      orderNo: input.orderNo,
      // Two decimals, as the document's own examples ("150.00") and responses ("1.00") show.
      amount: input.amount.toFixed(2),
      country: YAGOUT_COUNTRY,
      currency: YAGOUT_CURRENCY,
      transactionType: YAGOUT_TXN_TYPE,
      // The API answers in the response body; nothing is posted back to us.
      sucessUrl: '',
      failureUrl: '',
      channel: YAGOUT_API_CHANNEL,
    },
    item_details: { itemCount: '', itemValue: '', itemCategory: '' },
    cust_details: {
      customerName: '',
      emailId: input.emailId,
      mobileNumber: input.mobileNumber,
      uniqueId: '',
      // Customers pay from a verified session (Telegram or a one-time code).
      isLoggedIn: 'Y',
    },
    pg_details: {
      pg_Id: input.pgId,
      paymode: input.paymode,
      scheme_Id: input.schemeId,
      wallet_type: input.wallet,
    },
    bill_details: { billAddress: '', billCity: '', billState: '', billCountry: '', billZip: '' },
  };
}
