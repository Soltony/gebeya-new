'use client';

import { AlertTriangle, Ban, CheckCheck, Download, Landmark, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/shared/shadcn/alert';
import { Button } from '@/shared/shadcn/button';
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
import { Textarea } from '@/shared/shadcn/textarea';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import {
  downloadStatement,
  useApprove,
  useRecordPayment,
  useSettlement,
  useVoidSettlement,
} from '../hooks/use-settlements';
import {
  addisDay,
  errorMessage,
  formatDateTime,
  formatDay,
  formatEtb,
  formatRange,
  orderChannelLabel,
  paymentTypeLabel,
} from '../lib/format';
import type { Settlement, SettlementDetail } from '../types';
import { Fact, StatusBadge } from './shared';

/** One settlement: what it pays, to whom, its history, its discounts and the next step. */
export function SettlementSheet({
  id,
  onClose,
}: Readonly<{ id: string | null; onClose: () => void }>) {
  const detail = useSettlement(id);
  return (
    <Sheet open={!!id} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
        {detail.isLoading || !id ? (
          <div className="flex h-40 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : detail.isError || !detail.data ? (
          <p className="p-4 text-destructive">{errorMessage(detail.error)}</p>
        ) : (
          <Detail data={detail.data} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Detail({ data }: Readonly<{ data: SettlementDetail }>) {
  const { toast } = useToast();
  const { settlement: s, actions } = data;
  const approve = useApprove();
  const [dialog, setDialog] = useState<'payment' | 'void' | null>(null);
  const [downloading, setDownloading] = useState(false);

  const approveOne = () =>
    approve.mutate([s.id], {
      onSuccess: (result) => {
        if (result.approved.length)
          toast({ title: `${s.reference} approved`, description: 'It can be paid now.' });
        else
          toast({
            title: 'Not approved',
            description: result.refused[0]?.reason,
            variant: 'destructive',
          });
      },
      onError: (error) =>
        toast({ title: 'Not approved', description: errorMessage(error), variant: 'destructive' }),
    });

  const statement = async () => {
    setDownloading(true);
    try {
      await downloadStatement(s.id, s.reference);
    } catch (error) {
      toast({ title: 'No statement', description: errorMessage(error), variant: 'destructive' });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-5">
      <SheetHeader className="space-y-2 text-left">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="font-mono text-lg">{s.reference}</SheetTitle>
          <StatusBadge status={s.status} />
        </div>
        <SheetDescription>
          Bank discounts owed to{' '}
          <span className="font-medium text-foreground">{s.merchantName}</span> for orders placed{' '}
          {formatRange(s.firstOrderAt, s.lastOrderAt)} (cut-off {formatDay(s.cutoffDate)}).
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border bg-muted/30 p-4">
        <div>
          <p className="text-xs text-muted-foreground">
            {s.status === 'PAID'
              ? 'Amount paid'
              : s.status === 'VOID'
                ? 'Amount (void)'
                : 'Amount to pay'}
          </p>
          <p className="text-2xl font-semibold tabular-nums">{formatEtb(s.amount)}</p>
          <p className="text-xs text-muted-foreground">
            {s.orderCount} order{s.orderCount === 1 ? '' : 's'} · {s.lineCount} discount
            {s.lineCount === 1 ? '' : 's'}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Into account</p>
          <p className="font-mono text-base">{s.accountNumber ?? 'No account number on file'}</p>
        </div>
      </div>

      {data.problems.length ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            {data.problems.map((problem) => (
              <p key={problem}>{problem}</p>
            ))}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {actions.approve ? (
          <Button onClick={approveOne} disabled={approve.isPending}>
            {approve.isPending ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <CheckCheck className="mr-1 h-4 w-4" />
            )}
            Approve for payment
          </Button>
        ) : null}
        {actions.recordPayment ? (
          <Button onClick={() => setDialog('payment')}>
            <Landmark className="mr-1 h-4 w-4" /> Record payment
          </Button>
        ) : null}
        <Button variant="outline" onClick={statement} disabled={downloading}>
          {downloading ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-1 h-4 w-4" />
          )}
          Statement (Excel)
        </Button>
        {actions.void ? (
          <Button variant="ghost" className="text-destructive" onClick={() => setDialog('void')}>
            <Ban className="mr-1 h-4 w-4" /> Void
          </Button>
        ) : null}
      </div>
      {data.approveNote ? (
        <p className="text-sm text-muted-foreground">{data.approveNote}</p>
      ) : null}

      <dl className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
        <Fact label="Prepared">
          {formatDateTime(s.createdAt)} by {s.preparedByName ?? '—'}
        </Fact>
        <Fact label="Approved">
          {s.approvedAt ? `${formatDateTime(s.approvedAt)} by ${s.approvedByName ?? '—'}` : '—'}
        </Fact>
        {s.status === 'PAID' ? (
          <>
            <Fact label="Paid">
              {formatDay(s.paidOn)} · transfer{' '}
              <span className="font-mono">{s.paymentReference}</span>
            </Fact>
            <Fact label="Paid into">
              <span className="font-mono">{s.paidToAccount}</span>
            </Fact>
            <Fact label="Payment recorded">
              {formatDateTime(s.paymentRecordedAt)} by {s.paymentRecordedByName ?? '—'}
            </Fact>
            {s.paymentNote ? <Fact label="Payment note">{s.paymentNote}</Fact> : null}
          </>
        ) : null}
        {s.status === 'VOID' ? (
          <Fact label="Voided">
            {formatDateTime(s.voidedAt)} by {s.voidedByName ?? '—'}: {s.voidReason}
          </Fact>
        ) : null}
        {s.note ? <Fact label="Note">{s.note}</Fact> : null}
      </dl>

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Order date</TableHead>
              <TableHead>Order</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Item</TableHead>
              <TableHead>Discount</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.lines.map((line) => (
              <TableRow key={line.id} className={line.attention ? 'bg-red-50' : undefined}>
                <TableCell className="whitespace-nowrap text-xs">
                  {formatDateTime(line.orderDate)}
                </TableCell>
                <TableCell>
                  <span className="font-mono text-xs">{line.orderRef}</span>
                  {line.attention ? (
                    <div className="text-xs text-red-700">
                      Now {line.orderStatus?.toLowerCase().replaceAll('_', ' ') ?? 'removed'}
                    </div>
                  ) : null}
                </TableCell>
                <TableCell className="text-xs">
                  <div className="tabular-nums">{line.customer}</div>
                  <div className="text-muted-foreground">
                    {orderChannelLabel(line.channel)} · {paymentTypeLabel(line.paymentType)}
                  </div>
                </TableCell>
                <TableCell className="text-xs">
                  {line.itemName}{' '}
                  <span className="whitespace-nowrap text-muted-foreground">× {line.quantity}</span>
                </TableCell>
                <TableCell className="text-xs">{line.discountName}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">
                  {formatEtb(line.amount)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={5}>Total</TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">
                {formatEtb(s.amount)}
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>

      <PaymentDialog
        settlement={s}
        open={dialog === 'payment'}
        onOpenChange={(open) => setDialog(open ? 'payment' : null)}
      />
      <VoidDialog
        settlement={s}
        open={dialog === 'void'}
        onOpenChange={(open) => setDialog(open ? 'void' : null)}
      />
    </div>
  );
}

/** Records the transfer the business team made from core banking. */
function PaymentDialog({
  settlement: s,
  open,
  onOpenChange,
}: Readonly<{ settlement: Settlement; open: boolean; onOpenChange: (open: boolean) => void }>) {
  const { toast } = useToast();
  const record = useRecordPayment(s.id);
  const today = addisDay();
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(today);
  const [account, setAccount] = useState(s.accountNumber ?? '');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open) return;
    setReference('');
    setPaidOn(addisDay());
    setAccount(s.accountNumber ?? '');
    setNote('');
  }, [open, s.accountNumber]);

  const submit = () =>
    record.mutate(
      { reference, paidOn, paidToAccount: account, note: note.trim() || undefined },
      {
        onSuccess: (paid) => {
          toast({
            title: `${s.reference} paid`,
            description: `Transfer ${paid.settlement.paymentReference ?? ''} recorded.`,
          });
          onOpenChange(false);
        },
        onError: (error) =>
          toast({
            title: 'Not recorded',
            description: errorMessage(error),
            variant: 'destructive',
          }),
      },
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record payment</DialogTitle>
          <DialogDescription>
            After transferring{' '}
            <span className="font-semibold text-foreground">{formatEtb(s.amount)}</span> to{' '}
            {s.merchantName}, record the bank’s reference. A reference can be recorded once, so the
            same transfer never counts twice.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="ft">Transfer reference (FT)</Label>
            <Input
              id="ft"
              autoFocus
              placeholder="e.g. FT24310ABC12"
              value={reference}
              maxLength={60}
              onChange={(e) => setReference(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="paid-on">Value date</Label>
              <Input
                id="paid-on"
                type="date"
                max={today}
                value={paidOn}
                onChange={(e) => setPaidOn(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="paid-to">Paid into account</Label>
              <Input
                id="paid-to"
                value={account}
                maxLength={100}
                onChange={(e) => setAccount(e.target.value)}
              />
            </div>
          </div>
          {s.accountNumber && account.trim() && account.trim() !== s.accountNumber ? (
            <p className="flex items-center gap-1 text-xs text-amber-700">
              <AlertTriangle className="h-3 w-3" /> Not the merchant’s account on file (
              {s.accountNumber}).
            </p>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="pay-note">Note (optional)</Label>
            <Textarea
              id="pay-note"
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={record.isPending || reference.trim().length < 3 || !paidOn || !account.trim()}
            onClick={submit}
          >
            {record.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            Record payment of {formatEtb(s.amount)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Voids a settlement before it is paid: its discounts are due again. */
function VoidDialog({
  settlement: s,
  open,
  onOpenChange,
}: Readonly<{ settlement: Settlement; open: boolean; onOpenChange: (open: boolean) => void }>) {
  const { toast } = useToast();
  const voidIt = useVoidSettlement(s.id);
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  const submit = () =>
    voidIt.mutate(reason.trim(), {
      onSuccess: () => {
        toast({
          title: `${s.reference} voided`,
          description: 'Its discounts are due again and go into the next settlement.',
        });
        onOpenChange(false);
      },
      onError: (error) =>
        toast({ title: 'Not voided', description: errorMessage(error), variant: 'destructive' }),
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Void {s.reference}?</DialogTitle>
          <DialogDescription>
            Nothing has been paid for it. Its {s.lineCount} discount{s.lineCount === 1 ? '' : 's'} (
            {formatEtb(s.amount)}) become due again and go into the next settlement prepared for{' '}
            {s.merchantName}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="void-reason">Reason</Label>
          <Textarea
            id="void-reason"
            rows={3}
            maxLength={1000}
            placeholder="e.g. Wrong cut-off day"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Keep it
          </Button>
          <Button
            variant="destructive"
            disabled={voidIt.isPending || reason.trim().length < 5}
            onClick={submit}
          >
            {voidIt.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            Void settlement
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
