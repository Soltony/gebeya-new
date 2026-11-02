'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  Gift,
  Landmark,
  Loader2,
  PauseCircle,
  Pencil,
  RefreshCw,
  Share2,
  ShoppingBag,
  Wallet,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import {
  MiniHeader,
  tabHref,
  useBorrowerId,
} from '@/features/borrower-portal/components/mini/mini-shell';
import {
  btn,
  card,
  EmptyState,
  shortDate,
  Skeleton,
  ToneIcon,
} from '@/features/borrower-portal/components/mini/ui';
import { earnKeys, useEarnAction, useEarnOverview } from '../../hooks/use-earn';
import { formatMoney, formatPoints } from '../../lib/config';
import { copyText, messageOf } from '../../lib/customer';
import type { EarnOverview, PointsUseOptions, TransferSummary, WithdrawResult } from '../../types';
import { EarningsList, FriendsList, PaymentsList, PointsUsedList } from './earn-lists';
import {
  ChangeCodeSheet,
  RepayWithPointsSheet,
  WithdrawPointsSheet,
  WithdrawSheet,
} from './earn-sheets';

type Toast = ReturnType<typeof useToast>['toast'];

/** The transfer finishes a moment after the request: show its result without a reload. */
function useRefreshSoon() {
  const qc = useQueryClient();
  return () => {
    window.setTimeout(() => void qc.invalidateQueries({ queryKey: earnKeys.all }), 5_000);
  };
}

function Notice({
  tone,
  icon,
  children,
}: Readonly<{ tone: 'amber' | 'blue'; icon: ReactNode; children: ReactNode }>) {
  return (
    <div
      role="status"
      className={cn(
        'flex items-start gap-3 rounded-3xl p-4 text-sm ring-1 ring-inset',
        tone === 'amber'
          ? 'bg-amber-50 text-amber-900 ring-amber-600/20'
          : 'bg-sky-50 text-sky-900 ring-sky-600/15',
      )}
    >
      <span className="mt-0.5 shrink-0" aria-hidden>
        {icon}
      </span>
      <p>{children}</p>
    </div>
  );
}

function BigValue({ negative, children }: Readonly<{ negative: boolean; children: ReactNode }>) {
  return (
    <p
      className={cn(
        'mt-0.5 text-[28px] font-extrabold leading-tight tracking-tight tabular-nums',
        negative ? 'text-red-600' : 'text-stone-900',
      )}
    >
      {children}
    </p>
  );
}

function Figure({
  label,
  value,
  note,
}: Readonly<{ label: string; value: ReactNode; note?: ReactNode }>) {
  return (
    <div className="min-w-0">
      <p className="text-[13px] text-stone-500">{label}</p>
      <p className="text-[15px] font-bold tabular-nums text-stone-900">{value}</p>
      {note ? <p className="text-xs text-stone-500">{note}</p> : null}
    </div>
  );
}

/** The person's code on a dark card: the one thing this screen exists to hand out. */
function CodeCard({
  affiliate,
  friendOffer,
  toast,
}: Readonly<{
  affiliate: NonNullable<EarnOverview['affiliate']>;
  friendOffer: string | null;
  toast: Toast;
}>) {
  const [changing, setChanging] = useState(false);
  const { code } = affiliate;

  const copyCode = async () => {
    const ok = await copyText(code);
    toast(
      ok
        ? { title: 'Code copied' }
        : { title: 'Could not copy', description: `Your code is ${code}.`, variant: 'destructive' },
    );
  };

  const shareCode = async () => {
    const text = `Use my code ${code} when you join the app.${friendOffer ? ` ${friendOffer}` : ''}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text });
        return;
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return;
        // Sharing isn't allowed in this web view: copy the message instead.
      }
    }
    const ok = await copyText(text);
    toast(
      ok
        ? { title: 'Message copied', description: 'Paste it in any chat to share your code.' }
        : {
            title: 'Could not share',
            description: `Your code is ${code}.`,
            variant: 'destructive',
          },
    );
  };

  return (
    <section
      aria-label="Your code"
      className="mini-rise rounded-3xl bg-stone-900 p-5 text-white shadow-lg shadow-stone-900/10"
    >
      <p className="text-xs font-semibold uppercase tracking-wider text-white/60">Your code</p>
      <p className="mt-1 break-all font-mono text-[32px] font-bold leading-tight tracking-[0.12em]">
        {code}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void copyCode()}
          className="mini-pressable inline-flex h-12 items-center justify-center gap-2 rounded-full bg-white/10 text-[15px] font-semibold text-white ring-1 ring-inset ring-white/15 hover:bg-white/15"
        >
          <Copy className="h-4 w-4" aria-hidden />
          Copy
        </button>
        <button
          type="button"
          onClick={() => void shareCode()}
          disabled={affiliate.suspended}
          className={cn(btn.primary, 'px-3 shadow-none')}
        >
          <Share2 className="h-4 w-4" aria-hidden />
          Share
        </button>
      </div>
      <p className="mt-3 text-[13px] text-white/70">
        Friends enter this code in the app.
        {!affiliate.isCustomer && ` ${affiliate.typeLabel} code.`}
        {affiliate.canChangeCode && (
          <button
            type="button"
            onClick={() => setChanging(true)}
            className="ml-1.5 inline-flex items-center gap-1 font-semibold text-shop hover:underline"
          >
            <Pencil className="h-3 w-3" aria-hidden />
            Change code
          </button>
        )}
      </p>
      <ChangeCodeSheet
        open={changing}
        onOpenChange={setChanging}
        current={code}
        onChanged={(next) =>
          toast({ title: 'Code changed', description: `Your new code is ${next}.` })
        }
      />
    </section>
  );
}

function JoinCard({
  join,
  headline,
  toast,
}: Readonly<{ join: NonNullable<EarnOverview['join']>; headline: string | null; toast: Toast }>) {
  const action = useEarnAction<{ code: string; alreadyJoined: boolean }>();

  const getCode = () =>
    action.mutate(
      { action: 'JOIN' },
      {
        onSuccess: (result) =>
          toast({
            title: 'Your code is ready',
            description: `Share ${result.code} with your friends.`,
          }),
        onError: (e) =>
          toast({
            title: 'Could not get your code',
            description: messageOf(e, 'Please try again.'),
            variant: 'destructive',
          }),
      },
    );

  return (
    <section className={cn(card, 'mini-rise p-5 text-center')}>
      <ToneIcon tone="brand" className="mx-auto h-14 w-14">
        <Gift className="h-7 w-7" />
      </ToneIcon>
      <h2 className="mt-3 text-lg font-bold text-stone-900">Invite friends, earn rewards</h2>
      {headline ? <p className="mt-1 text-sm text-stone-600">{headline}</p> : null}
      {join.eligible ? (
        <button
          type="button"
          onClick={getCode}
          disabled={action.isPending}
          className={cn(btn.primary, 'mt-4 w-full')}
        >
          {action.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Get my code'}
        </button>
      ) : (
        <ul className="mt-4 space-y-2 rounded-2xl bg-amber-50 p-4 text-left text-sm text-amber-900 ring-1 ring-inset ring-amber-600/20">
          {join.reasons.map((reason) => (
            <li key={reason} className="flex gap-2">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const useTile =
  'mini-pressable flex h-[4.25rem] flex-col items-center justify-center gap-1 rounded-2xl bg-stone-50 text-[13px] font-semibold text-stone-800 ring-1 ring-inset ring-stone-200 hover:bg-stone-100 disabled:pointer-events-none disabled:opacity-45';

/** What the points can do, for each use the bank has switched on. */
function PointsActions({
  options,
  balance,
  borrowerId,
  toast,
}: Readonly<{
  options: PointsUseOptions;
  balance: number;
  borrowerId: string;
  toast: Toast;
}>) {
  const refreshSoon = useRefreshSoon();
  const [sheet, setSheet] = useState<'repay' | 'withdraw' | null>(null);
  const { shop, repayment, withdrawal } = options;
  if (!shop.enabled && !repayment.enabled && !withdrawal.enabled) return null;

  const canRepay =
    repayment.enabled && repayment.loans.length > 0 && balance >= repayment.minPoints;
  const canWithdraw = withdrawal.enabled && !!withdrawal.account && balance >= withdrawal.minPoints;

  const finished = (t: TransferSummary) => {
    const messages: Record<string, { title: string; description: string }> = {
      SUCCESS: {
        title: 'Done',
        description: `${formatMoney(t.amount)} paid with ${formatPoints(t.points)}. Reference ${t.reference}.`,
      },
      READY: {
        title: 'On its way',
        description: `${formatMoney(t.amount)} is being sent to your account ${t.account}.`,
      },
      SENDING: {
        title: 'On its way',
        description: `${formatMoney(t.amount)} is being sent. Reference ${t.reference}.`,
      },
      PENDING_REVIEW: {
        title: 'Requested',
        description: `The bank checks it before sending ${formatMoney(t.amount)}.`,
      },
      FAILED: {
        title: 'Not completed yet',
        description: `The bank is checking this payment (${t.reference}). Your points are kept until it is sorted out.`,
      },
    };
    toast(messages[t.status] ?? { title: 'Done', description: `Reference ${t.reference}.` });
    refreshSoon();
  };

  return (
    <div className="mt-4 border-t border-stone-100 pt-4">
      <div className="grid grid-cols-3 gap-2">
        {shop.enabled ? (
          <Link href={tabHref.shop(borrowerId)} className={useTile}>
            <ShoppingBag className="h-5 w-5" aria-hidden />
            Shop
          </Link>
        ) : (
          <button type="button" className={useTile} disabled>
            <ShoppingBag className="h-5 w-5" aria-hidden />
            Shop
          </button>
        )}
        <button
          type="button"
          className={useTile}
          disabled={!canRepay}
          onClick={() => setSheet('repay')}
        >
          <Landmark className="h-5 w-5" aria-hidden />
          Pay a loan
        </button>
        <button
          type="button"
          className={useTile}
          disabled={!canWithdraw}
          onClick={() => setSheet('withdraw')}
        >
          <Banknote className="h-5 w-5" aria-hidden />
          Withdraw
        </button>
      </div>
      {shop.enabled ? (
        <p className="mt-2 text-xs text-stone-500">
          In the shop, choose “Pay with points” on an item.
        </p>
      ) : null}
      {repayment.enabled ? (
        <RepayWithPointsSheet
          open={sheet === 'repay'}
          onOpenChange={(o) => setSheet(o ? 'repay' : null)}
          balance={balance}
          option={repayment}
          onDone={finished}
        />
      ) : null}
      {withdrawal.enabled ? (
        <WithdrawPointsSheet
          open={sheet === 'withdraw'}
          onOpenChange={(o) => setSheet(o ? 'withdraw' : null)}
          balance={balance}
          option={withdrawal}
          onDone={finished}
        />
      ) : null}
    </div>
  );
}

function PointsCard({
  wallet,
  actions,
}: Readonly<{ wallet: NonNullable<EarnOverview['points']>; actions: ReactNode }>) {
  return (
    <section className={cn(card, 'mini-rise p-5')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-stone-500">Your points</p>
          <BigValue negative={wallet.balance < 0}>{formatPoints(wallet.balance)}</BigValue>
          {wallet.balance > 0 && (
            <p className="text-sm text-stone-500">
              ≈ {formatMoney(wallet.balance * wallet.pointValue)}
            </p>
          )}
        </div>
        <ToneIcon tone="brand">
          <Coins className="h-5 w-5" />
        </ToneIcon>
      </div>
      {wallet.balance < 0 && (
        <p className="mt-1 text-[13px] text-red-600">
          Points that were taken back are recovered from your next points.
        </p>
      )}
      <div className="mt-4 border-t border-stone-100 pt-4">
        <Figure
          label="On hold"
          value={formatPoints(wallet.onHold)}
          note={wallet.nextReleaseAt ? `Next from ${shortDate(wallet.nextReleaseAt)}` : null}
        />
      </div>
      <p className="mt-2 text-xs text-stone-500">{wallet.note}</p>
      {actions}
    </section>
  );
}

function MoneyCard({
  balances,
  withdraw,
  payoutNote,
  toast,
}: Readonly<{
  balances: EarnOverview['balances'];
  withdraw: EarnOverview['withdraw'];
  /** Null on a points program: money there only comes from past payouts. */
  payoutNote: string | null;
  toast: Toast;
}>) {
  const refreshSoon = useRefreshSoon();
  const [withdrawing, setWithdrawing] = useState(false);

  const onWithdrawn = (result: WithdrawResult) => {
    toast(
      result.inReview
        ? {
            title: 'Withdrawal requested',
            description: `The bank checks it before sending ${formatMoney(result.net)}.`,
          }
        : {
            title: 'Withdrawal on its way',
            description: `${formatMoney(result.net)} is being sent to your account ${result.account ?? ''}.`,
          },
    );
    refreshSoon();
  };

  return (
    <section className={cn(card, 'mini-rise p-5')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-stone-500">Available</p>
          <BigValue negative={balances.available < 0}>{formatMoney(balances.available)}</BigValue>
        </div>
        <ToneIcon tone="brand">
          <Wallet className="h-5 w-5" />
        </ToneIcon>
      </div>
      {balances.available < 0 && (
        <p className="mt-1 text-[13px] text-red-600">
          A take-back is being recovered from your next earnings.
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-stone-100 pt-4">
        <Figure
          label="On hold"
          value={formatMoney(balances.onHold)}
          note={balances.nextReleaseAt ? `Next from ${shortDate(balances.nextReleaseAt)}` : null}
        />
        <Figure label="Paid to you" value={formatMoney(balances.paidOut)} />
      </div>
      {balances.beingPaid > 0 && (
        <p className="mt-2 text-[13px] text-sky-800">
          {formatMoney(balances.beingPaid)} is being paid to your account now.
        </p>
      )}
      {withdraw ? (
        withdraw.reason ? (
          <div className="mt-4 flex items-center justify-between gap-3 border-t border-stone-100 pt-4">
            <p className="text-[13px] text-stone-500">{withdraw.reason}</p>
            <button type="button" className={cn(btn.soft, 'shrink-0')} disabled>
              <Banknote className="h-4 w-4" aria-hidden />
              Withdraw
            </button>
          </div>
        ) : (
          <div className="mt-4 border-t border-stone-100 pt-4">
            <button
              type="button"
              className={cn(btn.primary, 'w-full px-3')}
              onClick={() => setWithdrawing(true)}
            >
              <Banknote className="h-5 w-5" aria-hidden />
              Withdraw {formatMoney(withdraw.net)}
            </button>
            <WithdrawSheet
              open={withdrawing}
              onOpenChange={setWithdrawing}
              offer={withdraw}
              onDone={onWithdrawn}
            />
          </div>
        )
      ) : null}
      {payoutNote ? <p className="mt-3 text-xs text-stone-500">{payoutNote}</p> : null}
    </section>
  );
}

function MonthCard({
  data,
  pointsProgram,
}: Readonly<{ data: EarnOverview; pointsProgram: boolean }>) {
  const { thisMonth, friends, program } = data;
  // The cap is set in Birr; points programs show it in points.
  const birrCap = program?.monthlyCap ?? 0;
  const cap = pointsProgram ? Math.round(birrCap * (program?.pointsPerBirr ?? 0)) : birrCap;
  const earned = pointsProgram ? thisMonth.earnedPoints : thisMonth.earned;
  const used = cap > 0 ? Math.min(100, Math.max(0, (earned / cap) * 100)) : 0;

  return (
    <section className={cn(card, 'mini-rise grid grid-cols-2 gap-4 p-5')}>
      <div className="min-w-0">
        <p className="text-[13px] text-stone-500">Earned this month</p>
        <p className="text-lg font-bold tabular-nums text-stone-900">
          {pointsProgram ? formatPoints(thisMonth.earnedPoints) : formatMoney(thisMonth.earned)}
        </p>
        {pointsProgram && thisMonth.earned > 0 ? (
          <p className="text-xs text-stone-500">and {formatMoney(thisMonth.earned)} in money</p>
        ) : null}
        {cap > 0 ? (
          <>
            <div
              role="progressbar"
              aria-label="Monthly limit used"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(used)}
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-200"
            >
              <div className="h-full rounded-full bg-shop-deep" style={{ width: `${used}%` }} />
            </div>
            <p className="mt-1 text-xs text-stone-500">
              Limit {pointsProgram ? formatPoints(cap) : formatMoney(cap)} a month
            </p>
          </>
        ) : null}
      </div>
      <div className="min-w-0">
        <p className="text-[13px] text-stone-500">Friends joined</p>
        <p className="text-lg font-bold tabular-nums text-stone-900">
          {thisMonth.friendsJoined}{' '}
          <span className="text-sm font-normal text-stone-500">this month</span>
        </p>
        <p className="text-xs text-stone-500">{friends.total} in total</p>
      </div>
    </section>
  );
}

type TabKey = 'friends' | 'earnings' | 'used' | 'payments';

function EarnTabs({
  data,
  pointsProgram,
  showMoney,
  showUsed,
}: Readonly<{
  data: EarnOverview;
  pointsProgram: boolean;
  showMoney: boolean;
  showUsed: boolean;
}>) {
  const tabs: Array<{ key: TabKey; label: ReactNode }> = [
    ...(data.affiliate
      ? [
          {
            key: 'friends' as const,
            label: (
              <>
                Friends <span className="tabular-nums opacity-60">{data.friends.total}</span>
              </>
            ),
          },
        ]
      : []),
    { key: 'earnings', label: pointsProgram ? 'History' : 'Earnings' },
    ...(showUsed ? [{ key: 'used' as const, label: 'Used' }] : []),
    ...(showMoney ? [{ key: 'payments' as const, label: 'Payments' }] : []),
  ];
  const [chosen, setChosen] = useState<TabKey | null>(null);
  // A tab can go away after a refresh (e.g. the program changed): fall back to the first.
  const active = tabs.some((t) => t.key === chosen) ? chosen : tabs[0]?.key;

  return (
    <section>
      <div
        role="tablist"
        aria-label="Your activity"
        className={cn(
          'grid rounded-full bg-stone-200/70 p-1',
          tabs.length === 4 && 'grid-cols-4',
          tabs.length === 3 && 'grid-cols-3',
          tabs.length === 2 && 'grid-cols-2',
        )}
      >
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active === tab.key}
            onClick={() => setChosen(tab.key)}
            className={cn(
              'flex h-10 min-w-0 items-center justify-center gap-1 rounded-full px-1 text-[13px] font-semibold transition',
              active === tab.key ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="mt-3">
        {active === 'friends' && <FriendsList friends={data.friends} />}
        {active === 'earnings' && (
          <EarningsList earnings={data.earnings} pointsProgram={pointsProgram} />
        )}
        {active === 'used' && data.pointsUse && (
          <PointsUsedList transfers={data.pointsUse.transfers} />
        )}
        {active === 'payments' && (
          <PaymentsList payments={data.payments} payoutNote={data.program?.payoutNote ?? null} />
        )}
      </div>
    </section>
  );
}

function HowItWorks({ lines }: Readonly<{ lines: string[] }>) {
  return (
    <section className={cn(card, 'p-5')}>
      <h2 className="text-[15px] font-bold text-stone-900">How it works</h2>
      <ul className="mt-3 space-y-2.5 text-sm text-stone-700">
        {lines.map((line) => (
          <li key={line} className="flex gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-shop-deep" aria-hidden />
            <span>{line}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The Earn screen of the mini app: the person's code, points and money, the
 * friends they brought in and what they earned from them, for customers and
 * agents alike.
 */
export function EarnPage() {
  const borrowerId = useBorrowerId();
  const { toast } = useToast();
  const overview = useEarnOverview();
  const data = overview.data;

  const affiliate = data?.affiliate ?? null;
  const program = data?.program ?? null;
  const wallet = data?.points ?? null;
  const hasRewards = !!data && (data.earnings.length > 0 || data.payments.length > 0);
  const showPoints = !!wallet && (!!affiliate || hasRewards || wallet.balance !== 0);
  const showMoney = !!data?.showMoney && (!!affiliate || hasRewards);
  const pointsProgram = program?.rewardType === 'POINTS';
  const showUsed = !!data?.pointsUse && (data.pointsUse.transfers.length > 0 || showPoints);

  return (
    <div className="flex min-h-dvh flex-col">
      <MiniHeader
        back={tabHref.shop(borrowerId)}
        title="Earn"
        subtitle="Invite friends and earn rewards"
      />
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 pb-10 pt-4">
        {overview.isPending ? (
          <>
            <Skeleton className="h-44 w-full rounded-3xl" />
            <Skeleton className="h-36 w-full rounded-3xl" />
            <Skeleton className="h-48 w-full rounded-3xl" />
          </>
        ) : null}

        {overview.isError && !data ? (
          <EmptyState
            tone="red"
            icon={<AlertTriangle className="h-9 w-9" />}
            title="Could not load this page"
            text={messageOf(overview.error, 'Please try again.')}
            action={
              <button
                type="button"
                className={cn(btn.outline, 'w-full')}
                onClick={() => void overview.refetch()}
                disabled={overview.isFetching}
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
                Try again
              </button>
            }
          />
        ) : null}

        {data ? (
          <>
            {affiliate?.suspended ? (
              <Notice tone="amber" icon={<AlertTriangle className="h-5 w-5" />}>
                Your code is on hold while the bank reviews your account. Your earnings are kept.
              </Notice>
            ) : null}
            {affiliate && program?.paused && !affiliate.suspended ? (
              <Notice tone="blue" icon={<PauseCircle className="h-5 w-5" />}>
                The program is paused, so friends can&apos;t use codes right now. Earnings you
                already have are kept.
              </Notice>
            ) : null}

            {affiliate ? (
              <CodeCard
                affiliate={affiliate}
                friendOffer={program?.friendOffer ?? null}
                toast={toast}
              />
            ) : null}
            {!affiliate && data.join ? (
              <JoinCard join={data.join} headline={program?.headline ?? null} toast={toast} />
            ) : null}

            {showPoints && wallet ? (
              <PointsCard
                wallet={wallet}
                actions={
                  data.pointsUse && !affiliate?.suspended ? (
                    <PointsActions
                      options={data.pointsUse}
                      balance={wallet.balance}
                      borrowerId={borrowerId}
                      toast={toast}
                    />
                  ) : null
                }
              />
            ) : null}

            {showMoney ? (
              <MoneyCard
                balances={data.balances}
                withdraw={data.withdraw}
                payoutNote={program && !pointsProgram ? program.payoutNote : null}
                toast={toast}
              />
            ) : null}

            {affiliate ? <MonthCard data={data} pointsProgram={pointsProgram} /> : null}

            {affiliate || hasRewards ? (
              <EarnTabs
                data={data}
                pointsProgram={pointsProgram}
                showMoney={showMoney}
                showUsed={showUsed}
              />
            ) : null}

            {program && (affiliate || data.join) ? <HowItWorks lines={program.howItWorks} /> : null}

            {!affiliate && !data.join && !hasRewards ? (
              <EmptyState
                icon={<Gift className="h-9 w-9" />}
                title="Nothing here yet"
                text="When the bank runs an invite program, you'll find it here."
              />
            ) : null}
          </>
        ) : null}
      </main>
    </div>
  );
}
