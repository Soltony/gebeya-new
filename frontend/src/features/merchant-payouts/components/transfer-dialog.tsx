'use client';

import { useTranslations } from 'next-intl';
import { AlertTriangle, Landmark } from 'lucide-react';
import { useState, type ReactNode } from 'react';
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
import { Textarea } from '@/shared/shadcn/textarea';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { useRecordTransfer } from '../hooks/use-payouts';
import { addisDay, formatEtb } from '../lib/format';
import type { Payout } from '../types';
import { ButtonIcon, useFailure } from './shared';

/** Records the transfer the business team made from core banking: the payout is paid. */
export function TransferDialog({
  payout,
  open,
  onOpenChange,
}: Readonly<{ payout: Payout; open: boolean; onOpenChange: (open: boolean) => void }>) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <TransferForm payout={payout} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function TransferForm({ payout: p, onClose }: Readonly<{ payout: Payout; onClose: () => void }>) {
  const t = useTranslations('merchantPayouts');
  const { toast } = useToast();
  const failure = useFailure();
  const record = useRecordTransfer(p.id);
  const today = addisDay();
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(today);
  const [account, setAccount] = useState(p.accountNumber ?? '');
  const [note, setNote] = useState('');
  const amount = formatEtb(p.amount);
  const paidToAccount = account.trim();

  const submit = () =>
    record.mutate(
      { reference: reference.trim(), paidOn, paidToAccount, note: note.trim() || undefined },
      {
        onSuccess: ({ payout }) => {
          toast({
            title: t('transfer.done', { reference: p.reference }),
            description: t('transfer.recorded', { transfer: payout.transferReference ?? '' }),
          });
          onClose();
        },
        onError: (error) => failure(t('transfer.notDone'), error),
      },
    );

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('transfer.title')}</DialogTitle>
        <DialogDescription>
          {p.sandbox
            ? t('transfer.introTest')
            : t.rich('transfer.intro', {
                b: (text: ReactNode) => (
                  <span className="font-semibold text-foreground">{text}</span>
                ),
                amount,
                merchant: p.merchantName,
              })}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="transfer-reference">{t('transfer.reference')}</Label>
          <Input
            id="transfer-reference"
            autoFocus
            placeholder={t('transfer.referenceExample')}
            value={reference}
            maxLength={60}
            onChange={(e) => setReference(e.target.value)}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="transfer-date">{t('transfer.valueDate')}</Label>
            <Input
              id="transfer-date"
              type="date"
              max={today}
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-account">{t('transfer.account')}</Label>
            <Input
              id="transfer-account"
              value={account}
              maxLength={100}
              onChange={(e) => setAccount(e.target.value)}
            />
          </div>
        </div>
        {p.accountNumber && paidToAccount && paidToAccount !== p.accountNumber ? (
          <p className="flex items-center gap-1 text-xs text-amber-700">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            {t('transfer.otherAccount', { account: p.accountNumber })}
          </p>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="transfer-note">{t('common.noteOptional')}</Label>
          <Textarea
            id="transfer-note"
            rows={2}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button
          disabled={record.isPending || reference.trim().length < 3 || !paidOn || !paidToAccount}
          onClick={submit}
        >
          <ButtonIcon icon={Landmark} busy={record.isPending} />
          {t('transfer.submit', { amount })}
        </Button>
      </DialogFooter>
    </>
  );
}
