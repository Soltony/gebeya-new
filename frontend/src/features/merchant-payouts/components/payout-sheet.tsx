'use client';

import { useLocale, useTranslations } from 'next-intl';
import { AlertTriangle, Ban, CheckCheck, Landmark, Loader2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Fact, StatusBadge } from '@/features/discount-settlements/components/shared';
import { Alert, AlertDescription } from '@/shared/shadcn/alert';
import { Button } from '@/shared/shadcn/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/shadcn/sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { paidWithLabel } from '@/shared/gebeya/lib/yagout-checkout';
import { downloadStatement, useApprove, usePayout } from '../hooks/use-payouts';
import {
  errorMessage,
  formatDateTime,
  formatDay,
  formatEtb,
  formatRange,
  orderChannelLabel,
} from '../lib/format';
import type { Payout, PayoutDetail } from '../types';
import { ButtonIcon, DownloadButton, TestPill, useFailure } from './shared';
import { TransferDialog } from './transfer-dialog';
import { VoidDialog } from './void-dialog';

/** One payout: what it pays, to whom, its history, its payments and the next step. */
export function PayoutSheet({
  id,
  merchantUser,
  onClose,
}: Readonly<{ id: string | null; merchantUser: boolean; onClose: () => void }>) {
  const t = useTranslations('merchantPayouts.common');
  const detail = usePayout(id);
  return (
    <Sheet open={!!id} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
        {detail.data ? (
          <Detail key={detail.data.payout.id} data={detail.data} merchantUser={merchantUser} />
        ) : (
          <>
            <SheetHeader>
              <SheetTitle>{t('payout')}</SheetTitle>
              <SheetDescription className={detail.isError ? 'text-destructive' : 'sr-only'}>
                {detail.isError ? errorMessage(detail.error, t('pleaseTryAgain')) : t('loading')}
              </SheetDescription>
            </SheetHeader>
            {detail.isError ? null : (
              <Loader2 className="mx-auto mt-12 h-5 w-5 animate-spin text-muted-foreground" />
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Detail({ data, merchantUser }: Readonly<{ data: PayoutDetail; merchantUser: boolean }>) {
  const locale = useLocale();
  const t = useTranslations('merchantPayouts');
  const { toast } = useToast();
  const failure = useFailure();
  const { payout: p, actions, problems } = data;
  const approve = useApprove();
  const [dialog, setDialog] = useState<'transfer' | 'void' | null>(null);

  const approveIt = () =>
    approve.mutate([p.id], {
      onSuccess: ({ approved, refused }) =>
        approved.length
          ? toast({
              title: t('sheet.approvedToast', { reference: p.reference }),
              description: t(p.sandbox ? 'sheet.testNote' : 'sheet.canBePaid'),
            })
          : toast({
              title: t('payouts.notApproved'),
              description: refused[0]?.reason,
              variant: 'destructive',
            }),
      onError: (error) => failure(t('payouts.notApproved'), error),
    });

  return (
    <div className="space-y-5">
      <SheetHeader className="space-y-2 text-left">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="font-mono text-lg">{p.reference}</SheetTitle>
          <StatusBadge status={p.status} />
          {p.sandbox ? <TestPill /> : null}
        </div>
        <SheetDescription>
          {t.rich('sheet.intro', {
            b: (text: ReactNode) => <span className="font-medium text-foreground">{text}</span>,
            merchant: p.merchantName,
            range: formatRange(p.firstPaidAt, p.lastPaidAt, locale),
            day: formatDay(p.cutoffDate, locale),
          })}
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border bg-muted/30 p-4">
        <div>
          <p className="text-xs text-muted-foreground">{t(`sheet.amount.${p.status}`)}</p>
          <p className="text-2xl font-semibold tabular-nums">{formatEtb(p.amount)}</p>
          <p className="text-xs text-muted-foreground">
            {t('common.nPayments', { count: p.paymentCount })}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{t('sheet.intoAccount')}</p>
          <p className="font-mono text-base">{p.accountNumber ?? t('common.noAccountNumber')}</p>
        </div>
      </div>
      {p.sandbox ? (
        <p className="text-sm text-amber-800">
          {t(merchantUser ? 'sheet.testNoteOwn' : 'sheet.testNote')}
        </p>
      ) : null}

      {problems.length ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            {problems.map(({ reason, orders }) => (
              <p key={reason}>
                {t(`sheet.problem.${reason}`, { count: orders.length, orders: orders.join(', ') })}
              </p>
            ))}
            {merchantUser ? null : (
              <p>{t(p.status === 'PAID' ? 'sheet.recover' : 'sheet.voidAndPrepare')}</p>
            )}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {actions.approve ? (
          <Button onClick={approveIt} disabled={approve.isPending}>
            <ButtonIcon icon={CheckCheck} busy={approve.isPending} /> {t('sheet.approve')}
          </Button>
        ) : null}
        {actions.recordTransfer ? (
          <Button onClick={() => setDialog('transfer')}>
            <ButtonIcon icon={Landmark} /> {t('transfer.title')}
          </Button>
        ) : null}
        <DownloadButton
          label={t('sheet.statement')}
          download={() => downloadStatement(p.id, p.reference)}
        />
        {actions.void ? (
          <Button variant="ghost" className="text-destructive" onClick={() => setDialog('void')}>
            <ButtonIcon icon={Ban} /> {t('sheet.void')}
          </Button>
        ) : null}
      </div>
      {data.needsAnotherApprover ? (
        <p className="text-sm text-muted-foreground">{t('sheet.needsAnother')}</p>
      ) : null}

      <History payout={p} />
      <Lines data={data} />

      <TransferDialog
        payout={p}
        open={dialog === 'transfer'}
        onOpenChange={(open) => setDialog(open ? 'transfer' : null)}
      />
      <VoidDialog
        payout={p}
        open={dialog === 'void'}
        onOpenChange={(open) => setDialog(open ? 'void' : null)}
      />
    </div>
  );
}

/** Who did what, and when. */
function History({ payout: p }: Readonly<{ payout: Payout }>) {
  const locale = useLocale();
  const t = useTranslations('merchantPayouts');
  const by = (at: string, name: string | null) =>
    t('sheet.by', { when: formatDateTime(at, locale), who: name ?? '—' });
  return (
    <dl className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
      <Fact label={t('payouts.prepared')}>{by(p.createdAt, p.preparedByName)}</Fact>
      <Fact label={t('sheet.approved')}>
        {p.approvedAt ? by(p.approvedAt, p.approvedByName) : '—'}
      </Fact>
      {p.status === 'PAID' ? (
        <>
          <Fact label={t('common.paid')}>
            {formatDay(p.paidOn, locale)} · <span className="font-mono">{p.transferReference}</span>
          </Fact>
          <Fact label={t('sheet.paidInto')}>
            <span className="font-mono">{p.paidToAccount}</span>
          </Fact>
          {p.transferRecordedAt ? (
            <Fact label={t('sheet.transferRecorded')}>
              {by(p.transferRecordedAt, p.transferRecordedByName)}
            </Fact>
          ) : null}
          {p.transferNote ? <Fact label={t('sheet.transferNote')}>{p.transferNote}</Fact> : null}
        </>
      ) : null}
      {p.voidedAt ? (
        <Fact label={t('sheet.voided')}>
          {by(p.voidedAt, p.voidedByName)}
          <div className="text-muted-foreground">{p.voidReason}</div>
        </Fact>
      ) : null}
      {p.note ? <Fact label={t('sheet.note')}>{p.note}</Fact> : null}
    </dl>
  );
}

/** The payments it covers. */
function Lines({ data: { payout, lines } }: Readonly<{ data: PayoutDetail }>) {
  const locale = useLocale();
  const t = useTranslations('merchantPayouts');
  const tg = useTranslations('gebeya.labels');
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('payments.paidAt')}</TableHead>
            <TableHead>{t('common.order')}</TableHead>
            <TableHead>{t('common.customer')}</TableHead>
            <TableHead>{t('payments.paidWith')}</TableHead>
            <TableHead className="text-right">{t('common.amount')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line) => (
            <TableRow key={line.id} className={line.notOwed ? 'bg-red-50' : undefined}>
              <TableCell className="whitespace-nowrap text-xs">
                {formatDateTime(line.paidAt, locale)}
              </TableCell>
              <TableCell>
                <span className="font-mono text-xs">{line.orderRef}</span>
                {line.notOwed ? (
                  <div className="text-xs text-red-700">{t(`notOwed.${line.notOwed}`)}</div>
                ) : null}
              </TableCell>
              <TableCell className="text-xs">
                <div className="tabular-nums">{line.customer}</div>
                <div className="text-muted-foreground">{orderChannelLabel(line.channel, tg)}</div>
              </TableCell>
              <TableCell className="text-xs">
                <div>{paidWithLabel(line.walletType) ?? '—'}</div>
                <div className="font-mono text-muted-foreground">{line.transactionRef}</div>
              </TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">
                {formatEtb(line.amount)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={4}>{t('common.total')}</TableCell>
            <TableCell className="whitespace-nowrap text-right tabular-nums">
              {formatEtb(payout.amount)}
            </TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}
