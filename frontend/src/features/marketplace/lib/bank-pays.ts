/**
 * What the bank pays a merchant for an order (its bank discounts and the
 * customer's loyalty points) and where that payment stands, as the Orders
 * screen says it. The state comes from the backend, which follows Discount
 * Settlements' own rule, so both screens agree.
 */

import type { Translate } from '@/shared/i18n/translate';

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
  t: Translate,
): BankPaysLabel {
  const you = viewer === 'MERCHANT';
  const amount = formatAmount(pays.amount);
  const reference = pays.settlement?.reference ?? '';
  const explanation = t('explanation', { viewer, points: pays.points > 0 ? 'yes' : 'no' });
  const warning = !pays.attention
    ? null
    : pays.state === 'PAID'
      ? you
        ? t('warning.paidMerchant')
        : t('warning.paidStaff')
      : you
        ? t('warning.unpaidMerchant')
        : t('warning.unpaidStaff');

  const label = (tone: BankPaysTone, title: string, detail: string): BankPaysLabel => ({
    tone,
    title,
    detail,
    warning,
    explanation,
  });

  switch (pays.state) {
    case 'PENDING_DELIVERY':
      return label('neutral', t('title.willPay', { viewer, amount }), t('detail.afterDelivery'));
    case 'DUE':
      return label('waiting', t('title.owes', { viewer, amount }), t('detail.due'));
    case 'PENDING_APPROVAL':
      return label(
        'waiting',
        t('title.owes', { viewer, amount }),
        t('detail.awaitingApproval', { reference }),
      );
    case 'APPROVED':
      return label(
        'approved',
        t('title.owes', { viewer, amount }),
        t('detail.approved', { reference }),
      );
    case 'PAID': {
      const parts = [
        pays.settlement?.paidOn
          ? t('detail.paidOn', { date: pays.settlement.paidOn })
          : t('detail.paid'),
        pays.settlement?.paymentReference
          ? t('detail.bankRef', { reference: pays.settlement.paymentReference })
          : null,
        reference || null,
      ].filter(Boolean);
      return label('paid', t('title.paid', { viewer, amount }), parts.join(' · '));
    }
    case 'CANCELLED':
      return label('neutral', t('title.nothingOwed'), t('detail.cancelled'));
  }
}
