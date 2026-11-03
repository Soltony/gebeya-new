'use client';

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
import { addisDay, errorMessage, formatDay, formatEtb, formatRange, plural } from '../lib/format';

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
              title: `Prepared ${result.created.length} settlement${result.created.length === 1 ? '' : 's'} (${formatEtb(total)})`,
              description: 'They wait for a second person’s approval under Settlements.',
            });
          }
          if (result.skipped.length)
            toast({
              title: `${result.skipped.length} not prepared`,
              description: result.skipped
                .map((s) => `${s.merchantName ?? s.merchantId}: ${s.reason}`)
                .join(' '),
              variant: 'destructive',
            });
          onOpenChange(false);
        },
        onError: (error) =>
          toast({
            title: 'Not prepared',
            description: errorMessage(error),
            variant: 'destructive',
          }),
      },
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Prepare settlements</DialogTitle>
          <DialogDescription>
            One settlement per merchant, with every bank discount due to it: orders delivered and
            placed up to the cut-off day, not in another settlement. A second person approves each
            one before it is paid.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="cutoff">Orders placed up to and including</Label>
            <Input
              id="cutoff"
              type="date"
              max={today}
              value={cutoffDate}
              onChange={(e) => setCutoffDate(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Daily, weekly or monthly: choose the last day of the period. Orders delivered later go
              into the next settlement.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="note">Note (optional)</Label>
            <Input
              id="note"
              maxLength={1000}
              placeholder="e.g. Week 45 settlement"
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
                    aria-label="Choose all"
                    checked={merchants.length > 0 && picked.length === merchants.length}
                    onCheckedChange={(on) =>
                      setChosen(
                        on === true ? new Set(merchants.map((m) => m.merchantId)) : new Set(),
                      )
                    }
                  />
                </TableHead>
                <TableHead>Merchant</TableHead>
                <TableHead>Orders placed</TableHead>
                <TableHead className="text-right">Orders</TableHead>
                <TableHead className="text-right">Due</TableHead>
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
                    {errorMessage(due.error)}
                  </TableCell>
                </TableRow>
              ) : merchants.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    Nothing is due for orders placed up to {formatDay(cutoffDate)}.
                  </TableCell>
                </TableRow>
              ) : (
                merchants.map((m) => (
                  <TableRow key={m.merchantId}>
                    <TableCell>
                      <Checkbox
                        aria-label={`Choose ${m.merchantName}`}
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
                        {m.accountNumber ?? 'No account number'}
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
                      {formatRange(m.firstOrderAt, m.lastOrderAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {m.orderCount}
                      <div className="text-xs text-muted-foreground">
                        {plural(m.lineCount, 'discount')}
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
            {picked.length} of {merchants.length} merchant{merchants.length === 1 ? '' : 's'} ·{' '}
            <span className="font-semibold text-foreground">{formatEtb(amount)}</span>
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button disabled={!picked.length || prepare.isPending || !cutoffDate} onClick={submit}>
              {prepare.isPending ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-1 h-4 w-4" />
              )}
              Prepare {picked.length || ''} settlement{picked.length === 1 ? '' : 's'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
