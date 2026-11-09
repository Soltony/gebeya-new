/**
 * What the bank pays a merchant for an order (its bank discounts and the
 * customer's loyalty points) and where that payment stands, as the Orders
 * screen says it. The state comes from the backend, which follows Discount
 * Settlements' own rule, so both screens agree.
 */

export type BankPaysState =
  'PENDING_DELIVERY' | 'DUE' | 'PENDING_APPROVAL' | 'APPROVED' | 'PAID' | 'CANCELLED';

export interface BankPays {
  /** Everything the bank funds on the order, in ETB. */
  amount: number;
  /** Of which the customer's loyalty points. */
  points: number;
  state: BankPaysState;
  /** The discount settlement it is in, if any. */
  settlement: {
    reference: string;
    status: string;
    paidOn: string | null;
    paymentReference: string | null;
  } | null;
  /** In a settlement while the order is no longer delivered. */
  attention: boolean;
}

/** A merchant looking at their own orders, or staff. */
export type OrdersViewer = 'MERCHANT' | 'STAFF';

export type BankPaysTone = 'neutral' | 'waiting' | 'approved' | 'paid';

export interface BankPaysLabel {
  tone: BankPaysTone;
  /** e.g. "Bank owes you 1.00 ETB". */
  title: string;
  /** e.g. "Due · paid in the next discount settlement". */
  detail: string;
  /** Set when the settlement needs correcting. */
  warning: string | null;
  /** The longer explanation, on hover. */
  explanation: string;
}

export function bankPaysLabel(
  pays: BankPays,
  viewer: OrdersViewer,
  formatAmount: (amount: number) => string,
): BankPaysLabel {
  const you = viewer === 'MERCHANT';
  const whom = you ? 'you' : 'the merchant';
  const amount = formatAmount(pays.amount);
  const reference = pays.settlement?.reference;
  const explanation =
    `The bank pays ${whom} the ${pays.points > 0 ? 'loyalty points and bank discounts' : 'bank discounts'} ` +
    'of this order through Discount Settlements, after the order is delivered.';
  const warning = !pays.attention
    ? null
    : pays.state === 'PAID'
      ? you
        ? 'The order is no longer delivered: the bank will take this back.'
        : 'The order is no longer delivered: recover this in Discount Settlements.'
      : you
        ? 'The order is no longer delivered: this won’t be paid.'
        : 'The order is no longer delivered: void its settlement in Discount Settlements.';

  const label = (tone: BankPaysTone, title: string, detail: string): BankPaysLabel => ({
    tone,
    title,
    detail,
    warning,
    explanation,
  });

  switch (pays.state) {
    case 'PENDING_DELIVERY':
      return label('neutral', `Bank will pay ${whom} ${amount}`, 'After the order is delivered');
    case 'DUE':
      return label(
        'waiting',
        `Bank owes ${whom} ${amount}`,
        'Due · paid in the next discount settlement',
      );
    case 'PENDING_APPROVAL':
      return label(
        'waiting',
        `Bank owes ${whom} ${amount}`,
        `In settlement ${reference}, awaiting approval`,
      );
    case 'APPROVED':
      return label(
        'approved',
        `Bank owes ${whom} ${amount}`,
        `Settlement ${reference} approved: payment on its way`,
      );
    case 'PAID': {
      const parts = [
        pays.settlement?.paidOn ? `Paid on ${pays.settlement.paidOn}` : 'Paid',
        pays.settlement?.paymentReference ? `bank ref ${pays.settlement.paymentReference}` : null,
        reference ?? null,
      ].filter(Boolean);
      return label('paid', `Bank paid ${whom} ${amount}`, parts.join(' · '));
    }
    case 'CANCELLED':
      return label('neutral', 'Nothing owed by the bank', 'The order was cancelled');
  }
}
