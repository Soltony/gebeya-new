'use client';

import { useLocale, useTranslations } from 'next-intl';
import { AlertTriangle, Loader2, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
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
import { usePrepare, useDue } from '../hooks/use-settlements';
import { addisDay, errorMessage, formatDay, formatEtb, formatRange } from '../lib/format';

/**
 * Prepares settlements: one per merchant chosen, with every discount due to it
 * for orders placed up to the cut-off day. They wait for a second person's
 * approval before anyone pays them.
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
  const locale = useLocale();
  const t = useTranslations('discountSettlements.prepareDialog');
  const { toast } = useToast();
  const today = addisDay();
  const [cutoffDate, setCutoffDate] = useState(today);
  const [note, setNote] = useState('');
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const due = useDue(cutoffDate, open);
  const prepare = usePrepare();
  const merchants = due.data?.merchants ?? [];

  // Every merchant with something due is chosen, or the one the dialog was opened for.
  useEffect(() => {
    if (!due.data) return;
    setChosen(
      new Set(
        due.data.merchants
          .filter((m) => !merchantId || m.merchantId === merchantId)
          .map((m) => m.merchantId),
      ),
    );
  }, [due.data, merchantId]);

  useEffect(() => {
    if (open) {
      setCutoffDate(addisDay());
      setNote('');
    }
  }, [open]);

  const picked = merchants.filter((m) => chosen.has(m.merchantId));
  const amount = picked.reduce((sum, m) => sum + Math.round(m.amount * 100), 0) / 100;

  const submit = () =>
    prepare.mutate(
      { cutoffDate, merchantIds: picked.map((m) => m.merchantId), note: note.trim() || undefined },
      {
        onSuccess: (result) => {
          if (result.created.length) {
            const total =
              result.created.reduce((sum, s) => sum + Math.round(s.amount * 100), 0) / 100;
            toast({
              title: t('preparedSettlement', {
                length: result.created.length,
                total: formatEtb(total),
              }),
              description: t('theyWaitForA'),
            });
          }
          if (result.skipped.length)
            toast({
              title: t('notPrepared', { length: result.skipped.length }),
              description: result.skipped
                .map((s) => `${s.merchantName ?? s.merchantId}: ${s.reason}`)
                .join(' '),
              variant: 'destructive',
            });
          onOpenChange(false);
        },
        onError: (error) =>
          toast({
            title: t('notPrepared2'),
            description: errorMessage(error, t('pleaseTryAgain')),
            variant: 'destructive',
          }),
      },
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('prepareSettlements')}</DialogTitle>
          <DialogDescription>{t('oneSettlementPerMerchant')}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="cutoff">{t('ordersPlacedUpTo')}</Label>
            <Input
              id="cutoff"
              type="date"
              max={today}
              value={cutoffDate}
              onChange={(e) => setCutoffDate(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t('dailyWeeklyOrMonthly')}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="note">{t('noteOptional')}</Label>
            <Input
              id="note"
              maxLength={1000}
              placeholder={t('eGWeek45')}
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
                    aria-label={t('chooseAll')}
                    checked={merchants.length > 0 && picked.length === merchants.length}
                    onCheckedChange={(on) =>
                      setChosen(
                        on === true ? new Set(merchants.map((m) => m.merchantId)) : new Set(),
                      )
                    }
                  />
                </TableHead>
                <TableHead>{t('merchant')}</TableHead>
                <TableHead>{t('ordersPlaced')}</TableHead>
                <TableHead className="text-right">{t('orders')}</TableHead>
                <TableHead className="text-right">{t('due')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {due.isLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ) : due.isError ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-destructive">
                    {errorMessage(due.error, t('pleaseTryAgain'))}
                  </TableCell>
                </TableRow>
              ) : merchants.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    {t('nothingIsDueFor', { cutoffDate: formatDay(cutoffDate, locale) })}
                  </TableCell>
                </TableRow>
              ) : (
                merchants.map((m) => (
                  <TableRow key={m.merchantId}>
                    <TableCell>
                      <Checkbox
                        aria-label={t('choose', { merchantName: m.merchantName })}
                        checked={chosen.has(m.merchantId)}
                        onCheckedChange={(on) =>
                          setChosen((current) => {
                            const next = new Set(current);
                            if (on === true) next.add(m.merchantId);
                            else next.delete(m.merchantId);
                            return next;
                          })
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{m.merchantName}</div>
                      <div className="text-xs text-muted-foreground">
                        {m.accountNumber ?? t('noAccountNumber')}
                      </div>
                      {m.warnings.map((warning) => (
                        <div
                          key={warning}
                          className="flex items-center gap-1 text-xs text-amber-700"
                        >
                          <AlertTriangle className="h-3 w-3" /> {warning}
                        </div>
                      ))}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {formatRange(m.firstOrderAt, m.lastOrderAt, locale)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {m.orderCount}
                      <div className="text-xs text-muted-foreground">
                        {t('nDiscounts', { count: m.lineCount })}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                      {formatEtb(m.amount)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <DialogFooter className="items-center gap-2 sm:justify-between">
          <span className="text-sm text-muted-foreground">
            {t('ofMerchant', {
              length: picked.length,
              length2: merchants.length,
            })}{' '}
            <span className="font-semibold text-foreground">{formatEtb(amount)}</span>
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button disabled={!picked.length || prepare.isPending || !cutoffDate} onClick={submit}>
              {prepare.isPending ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-1 h-4 w-4" />
              )}
              {t('prepareSettlement', {
                length: picked.length,
              })}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
