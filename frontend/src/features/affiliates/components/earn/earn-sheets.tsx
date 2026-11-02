'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { btn, MiniSheet, Row } from '@/features/borrower-portal/components/mini/ui';
import { useEarnAction, newRequestId } from '../../hooks/use-earn';
import { formatMoney, formatPoints, normalizeReferralCode } from '../../lib/config';
import { birrForPoints, customCodeProblem, pointsNeeded } from '../../lib/earn-rules';
import { maxPoints, messageOf } from '../../lib/customer';
import type {
  PointsUseOptions,
  TransferSummary,
  WithdrawalOffer,
  WithdrawResult,
} from '../../types';

const inputClass =
  'h-12 w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 text-[15px] text-stone-900 outline-none focus:border-shop-deep focus:bg-white focus:ring-2 focus:ring-shop/30';

function Problem({ message }: Readonly<{ message: string | null }>) {
  return message ? (
    <p role="alert" className="mt-3 text-sm text-red-600">
      {message}
    </p>
  ) : null;
}

function Footer({
  onCancel,
  onConfirm,
  pending,
  disabled,
  label,
}: Readonly<{
  onCancel: () => void;
  onConfirm: () => void;
  pending: boolean;
  disabled?: boolean;
  label: string;
}>) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <button type="button" className={btn.outline} onClick={onCancel} disabled={pending}>
        Cancel
      </button>
      <button
        type="button"
        className={cn(btn.primary, 'px-3')}
        onClick={onConfirm}
        disabled={pending || disabled}
      >
        {pending ? <Loader2 className="h-5 w-5 animate-spin" /> : label}
      </button>
    </div>
  );
}

/** A customer who got their own code replaces it once with one they choose. */
export function ChangeCodeSheet({
  open,
  onOpenChange,
  current,
  onChanged,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: string;
  onChanged: (code: string) => void;
}>) {
  const action = useEarnAction<{ code: string }>();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValue('');
      setError(null);
    }
  }, [open]);

  const save = () => {
    const code = normalizeReferralCode(value);
    const problem = customCodeProblem(code);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    action.mutate(
      { action: 'CHANGE_CODE', code },
      {
        onSuccess: (result) => {
          onChanged(result.code);
          onOpenChange(false);
        },
        onError: (e) => setError(messageOf(e, 'Could not change your code. Please try again.')),
      },
    );
  };

  return (
    <MiniSheet
      open={open}
      onOpenChange={(o) => !action.isPending && onOpenChange(o)}
      title="Choose your code"
      description={`You can change your code only once. ${current} will stop working, so share the new one.`}
      footer={
        <Footer
          onCancel={() => onOpenChange(false)}
          onConfirm={save}
          pending={action.isPending}
          disabled={value.length < 4}
          label="Save code"
        />
      }
    >
      <input
        value={value}
        onChange={(e) => {
          setValue(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
        }}
        maxLength={12}
        placeholder="e.g. ABEBE2026"
        aria-label="New code"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        className={cn(inputClass, 'font-mono uppercase tracking-widest')}
      />
      <p className="mt-2 text-xs text-stone-500">
        4 to 12 letters or numbers, with at least one letter.
      </p>
      <Problem message={error} />
    </MiniSheet>
  );
}

/** Money rewards: everything available within the limits, to the person's own account. */
export function WithdrawSheet({
  open,
  onOpenChange,
  offer,
  onDone,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  offer: WithdrawalOffer;
  onDone: (result: WithdrawResult) => void;
}>) {
  const action = useEarnAction<WithdrawResult>();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const submit = () =>
    action.mutate(
      { action: 'WITHDRAW' },
      {
        onSuccess: (result) => {
          onDone(result);
          onOpenChange(false);
        },
        onError: (e) => setError(messageOf(e, 'Could not withdraw. Please try again.')),
      },
    );

  return (
    <MiniSheet
      open={open}
      onOpenChange={(o) => !action.isPending && onOpenChange(o)}
      title="Withdraw your earnings"
      description={`The money goes to ${offer.account === 'your accounts' ? 'your accounts' : `your account ${offer.account}`}.`}
      footer={
        <Footer
          onCancel={() => onOpenChange(false)}
          onConfirm={submit}
          pending={action.isPending}
          label={`Withdraw ${formatMoney(offer.net)}`}
        />
      }
    >
      <div className="space-y-2 rounded-2xl bg-stone-50 p-4">
        <Row label="Earnings" value={formatMoney(offer.gross)} />
        {offer.tax > 0 && <Row label="Tax" value={`−${formatMoney(offer.tax)}`} />}
        <Row strong label="You receive" value={formatMoney(offer.net)} />
      </div>
      <p className="mt-3 text-[13px] text-stone-600">
        {offer.needsReview
          ? 'The bank checks this amount before sending it, usually within a working day.'
          : 'The money is sent right away.'}
      </p>
      <Problem message={error} />
    </MiniSheet>
  );
}

/** Points to Birr, sent to the person's own account. */
export function WithdrawPointsSheet({
  open,
  onOpenChange,
  balance,
  option,
  onDone,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  balance: number;
  option: PointsUseOptions['withdrawal'];
  onDone: (transfer: TransferSummary) => void;
}>) {
  const limit = maxPoints(balance, option);
  const action = useEarnAction<TransferSummary>();
  const [points, setPoints] = useState('');
  const [requestId, setRequestId] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPoints(String(limit));
      setRequestId(newRequestId());
      setError(null);
    }
  }, [open, limit]);

  const value = Number(points);
  const whole = Number.isInteger(value) && value > 0;
  const amount = whole ? birrForPoints(value, option.rate) : 0;
  const valid = whole && value >= option.minPoints && value <= limit;

  const submit = () =>
    action.mutate(
      { action: 'WITHDRAW_POINTS', points: value, requestId },
      {
        onSuccess: (transfer) => {
          onDone(transfer);
          onOpenChange(false);
        },
        onError: (e) => setError(messageOf(e, 'Could not withdraw. Please try again.')),
      },
    );

  return (
    <MiniSheet
      open={open}
      onOpenChange={(o) => !action.isPending && onOpenChange(o)}
      title="Withdraw points"
      description={`1 point = ${option.rate} ETB. The money goes to your account ${option.account ?? ''}.`}
      footer={
        <Footer
          onCancel={() => onOpenChange(false)}
          onConfirm={submit}
          pending={action.isPending}
          disabled={!valid}
          label={`Withdraw ${formatMoney(amount)}`}
        />
      }
    >
      <label htmlFor="withdraw-points" className="text-sm font-medium text-stone-700">
        Points
      </label>
      <input
        id="withdraw-points"
        value={points}
        onChange={(e) => {
          setPoints(e.target.value.replace(/\D/g, ''));
          setError(null);
        }}
        inputMode="numeric"
        placeholder={`At least ${option.minPoints}`}
        className={cn(inputClass, 'mt-1.5 tabular-nums')}
      />
      <p className="mt-2 text-xs text-stone-500">
        From {formatPoints(option.minPoints)}, up to {formatPoints(limit)} now.
      </p>
      <div className="mt-4 rounded-2xl bg-stone-50 p-4">
        <Row strong label="You receive" value={formatMoney(amount)} />
      </div>
      <p className="mt-3 text-[13px] text-stone-600">
        {amount > option.autoApproveUpTo
          ? 'The bank checks this amount before sending it, usually within a working day.'
          : 'The money is sent right away.'}
      </p>
      <Problem message={error} />
    </MiniSheet>
  );
}

/** Pays (part of) what a loan needs now with points. */
export function RepayWithPointsSheet({
  open,
  onOpenChange,
  balance,
  option,
  onDone,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  balance: number;
  option: PointsUseOptions['repayment'];
  onDone: (transfer: TransferSummary) => void;
}>) {
  const limit = maxPoints(balance, option);
  const action = useEarnAction<TransferSummary>();
  const [loanId, setLoanId] = useState('');
  const [amount, setAmount] = useState('');
  const [requestId, setRequestId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const loan = option.loans.find((l) => l.id === loanId) ?? null;

  // What the points allow, never more than the loan needs now (in cents).
  const suggested = (due: number) =>
    Math.min(due, Math.floor(birrForPoints(limit, option.rate) * 100) / 100);

  useEffect(() => {
    if (!open) return;
    const first = option.loans[0];
    setLoanId(first?.id ?? '');
    setAmount(first ? String(suggested(first.due)) : '');
    setRequestId(newRequestId());
    setError(null);
    // The defaults are set once, when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const value = Number(amount);
  const points = value > 0 ? pointsNeeded(value, option.rate) : 0;
  const valid =
    !!loan && value > 0 && value <= loan.due && points >= option.minPoints && points <= limit;

  const submit = () =>
    action.mutate(
      { action: 'REPAY_WITH_POINTS', loanId, amount: value, requestId },
      {
        onSuccess: (transfer) => {
          onDone(transfer);
          onOpenChange(false);
        },
        onError: (e) => setError(messageOf(e, 'Could not pay the loan. Please try again.')),
      },
    );

  return (
    <MiniSheet
      open={open}
      onOpenChange={(o) => !action.isPending && onOpenChange(o)}
      title="Pay a loan with points"
      description={`1 point = ${option.rate} ETB. The payment goes straight to your loan.`}
      footer={
        <Footer
          onCancel={() => onOpenChange(false)}
          onConfirm={submit}
          pending={action.isPending}
          disabled={!valid}
          label={`Pay ${formatMoney(value || 0)}`}
        />
      }
    >
      <div className="space-y-2" role="radiogroup" aria-label="Loan">
        {option.loans.map((l) => (
          <button
            key={l.id}
            type="button"
            role="radio"
            aria-checked={l.id === loanId}
            onClick={() => {
              setLoanId(l.id);
              setAmount(String(suggested(l.due)));
              setError(null);
            }}
            className={cn(
              'w-full rounded-2xl p-3.5 text-left ring-1 ring-inset transition',
              l.id === loanId
                ? 'bg-shop-soft ring-shop-deep/40'
                : 'bg-white ring-stone-200 hover:bg-stone-50',
            )}
          >
            <span className="block text-sm font-semibold text-stone-900">{l.label}</span>
            <span className="block text-xs text-stone-500">Due now: {formatMoney(l.due)}</span>
          </button>
        ))}
      </div>
      <label htmlFor="repay-amount" className="mt-4 block text-sm font-medium text-stone-700">
        Amount (ETB)
      </label>
      <input
        id="repay-amount"
        value={amount}
        onChange={(e) => {
          setAmount(e.target.value.replace(/[^\d.]/g, ''));
          setError(null);
        }}
        inputMode="decimal"
        className={cn(inputClass, 'mt-1.5 tabular-nums')}
      />
      <p className="mt-2 text-xs text-stone-500">
        Uses {formatPoints(points)} (from {formatPoints(option.minPoints)}; you can use up to{' '}
        {formatPoints(limit)} now).
      </p>
      <Problem message={error} />
    </MiniSheet>
  );
}
