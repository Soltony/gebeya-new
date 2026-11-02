'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { card, Pill, shortDate, type Tone } from '@/features/borrower-portal/components/mini/ui';
import { formatMoney, formatPoints } from '../../lib/config';
import type { EarningState, PaymentState } from '../../lib/earn-rules';
import type {
  EarnEarning,
  EarnOverview,
  EarnPayment,
  FriendProgress,
  TransferSummary,
} from '../../types';

type PillSpec = { label: string; tone: Tone };

const FRIEND_PILLS: Record<FriendProgress, PillSpec> = {
  JOINED: { label: 'Joined', tone: 'neutral' },
  ORDERED: { label: 'Ordered', tone: 'blue' },
  BORROWED: { label: 'Has a loan', tone: 'amber' },
  REPAID: { label: 'Repaid', tone: 'green' },
  NOT_COUNTED: { label: 'Not counted', tone: 'red' },
};

const EARNING_PILLS: Record<EarningState, PillSpec> = {
  ON_HOLD: { label: 'On hold', tone: 'amber' },
  AVAILABLE: { label: 'Available', tone: 'green' },
  BEING_PAID: { label: 'Being paid', tone: 'blue' },
  PAID: { label: 'Paid', tone: 'neutral' },
  CREDITED: { label: 'Added', tone: 'green' },
  CANCELLED: { label: 'Cancelled', tone: 'red' },
  TAKEN_BACK: { label: 'Taken back', tone: 'red' },
};

const PAYMENT_PILLS: Record<PaymentState, PillSpec> = {
  PAID: { label: 'Paid', tone: 'green' },
  PROCESSING: { label: 'Processing', tone: 'blue' },
  IN_REVIEW: { label: 'Being checked', tone: 'blue' },
  DELAYED: { label: 'Delayed', tone: 'amber' },
  DECLINED: { label: 'Declined', tone: 'red' },
  RETURNED: { label: 'Not sent', tone: 'neutral' },
};

const TRANSFER_PILLS: Record<string, PillSpec> = {
  RESERVED: { label: 'Points held', tone: 'amber' },
  PENDING_REVIEW: { label: 'Being checked', tone: 'blue' },
  READY: { label: 'Processing', tone: 'blue' },
  SENDING: { label: 'Processing', tone: 'blue' },
  SUCCESS: { label: 'Done', tone: 'green' },
  FAILED: { label: 'Delayed', tone: 'amber' },
  SENT_UNAPPLIED: { label: 'Being checked', tone: 'amber' },
  CANCELLED: { label: 'Points returned', tone: 'neutral' },
};

const PURPOSE_LABELS: Record<string, string> = {
  SHOP: 'Shop order',
  REPAYMENT: 'Loan repayment',
  WITHDRAWAL: 'Withdrawal',
};

export const signedMoney = (amount: number) =>
  amount > 0 ? `+${formatMoney(amount)}` : formatMoney(amount);
export const signedPoints = (points: number) =>
  points > 0 ? `+${formatPoints(points)}` : formatPoints(points);

function earningNote(earning: EarnEarning): string {
  const points = earning.points != null;
  switch (earning.state) {
    case 'ON_HOLD':
      return earning.availableFrom
        ? `Available from ${shortDate(earning.availableFrom)}`
        : 'On hold';
    case 'AVAILABLE':
      return 'Paid in the next payout';
    case 'BEING_PAID':
      return 'Being paid to your account';
    case 'PAID':
      return 'Paid to your account';
    case 'CREDITED':
      return 'Added to your points';
    case 'CANCELLED':
      return earning.reason ?? 'Cancelled';
    case 'TAKEN_BACK':
      return `${earning.reason ? `${earning.reason} ` : ''}${points ? 'Removed from your points.' : 'Deducted from your earnings.'}`;
  }
}

function paymentNote(payment: EarnPayment): string {
  switch (payment.state) {
    case 'PAID':
      return payment.tax > 0 ? `Tax ${formatMoney(payment.tax)} deducted` : 'Paid to your account';
    case 'PROCESSING':
      return 'Being sent to your account';
    case 'IN_REVIEW':
      return 'The bank checks it before sending';
    case 'DELAYED':
      return 'The bank is checking this payment';
    case 'DECLINED':
      return 'Declined. The money is back in your balance';
    case 'RETURNED':
      return 'Not sent. The money is back in your balance';
  }
}

function List({ children }: Readonly<{ children: ReactNode }>) {
  return <ul className={cn(card, 'divide-y divide-stone-100')}>{children}</ul>;
}

function Line({
  title,
  note,
  value,
  valueClass,
  pill,
}: Readonly<{
  title: ReactNode;
  note: ReactNode;
  value?: ReactNode;
  valueClass?: string;
  pill: PillSpec;
}>) {
  return (
    <li className="flex items-start justify-between gap-3 px-4 py-3.5">
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-stone-900">{title}</p>
        <p className="mt-0.5 text-[13px] leading-snug text-stone-500">{note}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {value != null ? (
          <span className={cn('text-[15px] font-bold tabular-nums', valueClass)}>{value}</span>
        ) : null}
        <Pill tone={pill.tone}>{pill.label}</Pill>
      </div>
    </li>
  );
}

export function Empty({ children }: Readonly<{ children: ReactNode }>) {
  return <p className={cn(card, 'px-6 py-8 text-center text-sm text-stone-500')}>{children}</p>;
}

export function FriendsList({ friends }: Readonly<{ friends: EarnOverview['friends'] }>) {
  const [search, setSearch] = useState('');
  const shown = useMemo(() => {
    const digits = search.replace(/\D/g, '');
    return digits ? friends.items.filter((f) => f.phone.includes(digits)) : friends.items;
  }, [friends.items, search]);

  if (friends.items.length === 0) {
    return <Empty>No friends yet. Share your code to get started.</Empty>;
  }
  return (
    <div className="space-y-3">
      {friends.items.length > 10 && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by last digits"
            aria-label="Search friends by the last digits of their phone"
            inputMode="numeric"
            className="h-11 w-full rounded-full border border-stone-200 bg-white pl-10 pr-4 text-[15px] outline-none focus:border-shop-deep focus:ring-2 focus:ring-shop/30"
          />
        </div>
      )}
      <List>
        {shown.map((friend) => (
          <Line
            key={friend.id}
            title={`•••• ${friend.phone}`}
            note={`Joined ${shortDate(friend.joinedAt)}`}
            value={
              friend.earnedPoints !== 0
                ? signedPoints(friend.earnedPoints)
                : friend.earned !== 0
                  ? signedMoney(friend.earned)
                  : null
            }
            valueClass={
              friend.earnedPoints < 0 || friend.earned < 0 ? 'text-red-600' : 'text-emerald-700'
            }
            pill={FRIEND_PILLS[friend.progress]}
          />
        ))}
        {shown.length === 0 && (
          <li className="px-4 py-6 text-center text-sm text-stone-500">
            No friend matches those digits.
          </li>
        )}
      </List>
      {friends.total > friends.items.length && (
        <p className="px-1 text-xs text-stone-500">
          Showing your latest {friends.items.length} of {friends.total} friends.
        </p>
      )}
    </div>
  );
}

export function EarningsList({
  earnings,
  pointsProgram,
}: Readonly<{ earnings: EarnEarning[]; pointsProgram: boolean }>) {
  if (earnings.length === 0) {
    return (
      <Empty>
        {pointsProgram
          ? 'No points yet. You earn points when your friends use the app.'
          : 'No earnings yet. You earn when your friends use the app.'}
      </Empty>
    );
  }
  return (
    <List>
      {earnings.map((earning) => {
        const value = earning.points ?? earning.amount;
        return (
          <Line
            key={earning.id}
            title={earning.title}
            note={`${shortDate(earning.date)} · ${earningNote(earning)}`}
            value={
              earning.points != null ? signedPoints(earning.points) : signedMoney(earning.amount)
            }
            valueClass={
              earning.state === 'CANCELLED'
                ? 'text-stone-400 line-through'
                : value < 0
                  ? 'text-red-600'
                  : 'text-stone-900'
            }
            pill={EARNING_PILLS[earning.state]}
          />
        );
      })}
    </List>
  );
}

export function PaymentsList({
  payments,
  payoutNote,
}: Readonly<{ payments: EarnPayment[]; payoutNote: string | null }>) {
  if (payments.length === 0) return <Empty>No payments yet. {payoutNote ?? ''}</Empty>;
  return (
    <List>
      {payments.map((payment) => (
        <Line
          key={payment.id}
          title={payment.withdrawal ? 'Withdrawal' : 'Payment to your account'}
          note={`${shortDate(payment.date)} · ${paymentNote(payment)}`}
          value={formatMoney(payment.amount)}
          valueClass="text-stone-900"
          pill={PAYMENT_PILLS[payment.state]}
        />
      ))}
    </List>
  );
}

/** What the person used points for, with the reference to quote to the bank. */
export function PointsUsedList({ transfers }: Readonly<{ transfers: TransferSummary[] }>) {
  if (transfers.length === 0) return <Empty>You haven&apos;t used points yet.</Empty>;
  return (
    <List>
      {transfers.slice(0, 20).map((t) => (
        <Line
          key={t.id}
          title={PURPOSE_LABELS[t.purpose] ?? t.purpose}
          note={`${shortDate(t.createdAt)} · ${formatMoney(t.amount)} to ${t.account} · ${t.reference}`}
          value={`-${formatPoints(t.points)}`}
          valueClass={t.status === 'CANCELLED' ? 'text-stone-400 line-through' : 'text-stone-900'}
          pill={TRANSFER_PILLS[t.status] ?? { label: t.status, tone: 'neutral' }}
        />
      ))}
    </List>
  );
}
