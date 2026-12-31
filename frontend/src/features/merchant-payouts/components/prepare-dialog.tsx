'use client';

import { useLocale, useTranslations } from 'next-intl';
import { AlertTriangle, Send } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/shadcn/button';
import { Checkbox } from '@/shared/shadcn/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { useDue, usePrepare } from '../hooks/use-payouts';
import { addisDay, formatDay, formatEtb, formatRange, sumOf } from '../lib/format';
import type { DueMerchant } from '../types';
import { ButtonIcon, Rows, useFailure } from './shared';

/**
 * Prepares payouts: one per merchant chosen, with every payment due to it that
 * customers made up to the cut-off day. They wait for a second person's approval
 * before anyone transfers the money.
 */
export function PrepareDialog({
  open,
  onOpenChange,
  merchantId,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opened from one merchant's row: only that merchant is chosen. */
  merchantId?: string;
}>) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <PrepareForm merchantId={merchantId} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function PrepareForm({
  merchantId,
  onClose,
}: Readonly<{ merchantId?: string; onClose: () => void }>) {
  const locale = useLocale();
  const t = useTranslations('merchantPayouts');
  const { toast } = useToast();
  const failure = useFailure();
  const today = addisDay();
  const [cutoffDate, setCutoffDate] = useState(today);
  const [note, setNote] = useState('');
  /** What was ticked or cleared by hand; the others keep their starting tick. */
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const due = useDue(cutoffDate, true);
  const prepare = usePrepare();

  const merchants = due.data?.merchants ?? [];
  const isChosen = (m: DueMerchant) =>
    ticks[m.merchantId] ?? (!merchantId || m.merchantId === merchantId);
  const chosen = merchants.filter(isChosen);

  const submit = () =>
    prepare.mutate(
      { cutoffDate, merchantIds: chosen.map((m) => m.merchantId), note: note.trim() || undefined },
      {
        onSuccess: ({ created, skipped }) => {
          if (created.length)
            toast({
              title: t('prepare.done', {
                count: created.length,
                amount: formatEtb(sumOf(created)),
              }),
              description: t('prepare.next'),
            });
          if (skipped.length)
            toast({
              title: t('prepare.notDoneN', { count: skipped.length }),
              description: skipped
                .map((s) => `${s.merchantName ?? s.merchantId}: ${s.reason}`)
                .join(' '),
              variant: 'destructive',
            });
          onClose();
        },
        onError: (error) => failure(t('prepare.notDone'), error),
      },
    );

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('prepare.title')}</DialogTitle>
        <DialogDescription>{t('prepare.intro')}</DialogDescription>
      </DialogHeader>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="payout-cutoff">{t('prepare.upTo')}</Label>
          <Input
            id="payout-cutoff"
            type="date"
            max={today}
            value={cutoffDate}
            onChange={(e) => setCutoffDate(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">{t('prepare.upToHint')}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="payout-note">{t('common.noteOptional')}</Label>
          <Input
            id="payout-note"
            maxLength={1000}
            placeholder={t('prepare.noteExample')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  aria-label={t('prepare.chooseAll')}
                  disabled={!merchants.length}
                  checked={merchants.length > 0 && chosen.length === merchants.length}
                  onCheckedChange={(on) =>
                    setTicks(Object.fromEntries(merchants.map((m) => [m.merchantId, on === true])))
                  }
                />
              </TableHead>
              <TableHead>{t('common.merchant')}</TableHead>
              <TableHead>{t('common.customersPaid')}</TableHead>
              <TableHead className="text-right">{t('common.payments')}</TableHead>
              <TableHead className="text-right">{t('state.DUE')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <Rows
              query={due}
              columns={5}
              none={
                cutoffDate
                  ? t('prepare.none', { day: formatDay(cutoffDate, locale) })
                  : t('prepare.chooseDay')
              }
            >
              {merchants.map((m) => (
                <TableRow key={m.merchantId}>
                  <TableCell>
                    <Checkbox
                      aria-label={t('prepare.choose', { merchant: m.merchantName })}
                      checked={isChosen(m)}
                      onCheckedChange={(on) =>
                        setTicks((current) => ({ ...current, [m.merchantId]: on === true }))
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{m.merchantName}</div>
                    {m.accountNumber ? (
                      <div className="text-xs text-muted-foreground">{m.accountNumber}</div>
                    ) : null}
                    {m.warnings.map((warning) => (
                      <div key={warning} className="flex items-center gap-1 text-xs text-amber-700">
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        {t(`prepare.warning.${warning}`)}
                      </div>
                    ))}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    {formatRange(m.firstPaidAt, m.lastPaidAt, locale)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{m.paymentCount}</TableCell>
                  <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                    {formatEtb(m.amount)}
                  </TableCell>
                </TableRow>
              ))}
            </Rows>
          </TableBody>
        </Table>
      </div>

      <DialogFooter className="items-center gap-2 sm:justify-between">
        <span className="text-sm text-muted-foreground">
          {t('prepare.chosen', { chosen: chosen.length, count: merchants.length })} ·{' '}
          <span className="font-semibold text-foreground">{formatEtb(sumOf(chosen))}</span>
        </span>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={!chosen.length || prepare.isPending} onClick={submit}>
            <ButtonIcon icon={Send} busy={prepare.isPending} />
            {t('prepare.submit', { count: chosen.length })}
          </Button>
        </div>
      </DialogFooter>
    </>
  );
}
