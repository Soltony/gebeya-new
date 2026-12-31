import { LINE_STATE_STYLES } from '@/features/discount-settlements/lib/format';
import type { PaymentState } from '../types';

export {
  addisDay,
  daysSince,
  errorMessage,
  formatDateTime,
  formatDay,
  formatEtb,
  formatRange,
  orderChannelLabel,
} from '@/features/discount-settlements/lib/format';

/** The colours of the discount settlements; money that goes back to a customer stands out. */
export const PAYMENT_STATE_STYLES: Record<PaymentState, string> = {
  ...LINE_STATE_STYLES,
  REFUND: 'border-rose-300 bg-rose-50 text-rose-800',
};

/** A sum of amounts, exact to the cent. */
export const sumOf = (items: ReadonlyArray<{ amount: number }>): number =>
  items.reduce((sum, item) => sum + Math.round(item.amount * 100), 0) / 100;
