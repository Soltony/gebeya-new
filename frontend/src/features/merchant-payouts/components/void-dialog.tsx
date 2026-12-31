'use client';

import { useTranslations } from 'next-intl';
import { Ban } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/shadcn/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import { Label } from '@/shared/shadcn/label';
import { Textarea } from '@/shared/shadcn/textarea';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { useVoidPayout } from '../hooks/use-payouts';
import { formatEtb } from '../lib/format';
import type { Payout } from '../types';
import { ButtonIcon, useFailure } from './shared';

/** Voids a payout before the money is transferred: its payments are due again. */
export function VoidDialog({
  payout,
  open,
  onOpenChange,
}: Readonly<{ payout: Payout; open: boolean; onOpenChange: (open: boolean) => void }>) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <VoidForm payout={payout} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function VoidForm({ payout: p, onClose }: Readonly<{ payout: Payout; onClose: () => void }>) {
  const t = useTranslations('merchantPayouts');
  const { toast } = useToast();
  const failure = useFailure();
  const voidIt = useVoidPayout(p.id);
  const [reason, setReason] = useState('');

  const submit = () =>
    voidIt.mutate(reason.trim(), {
      onSuccess: () => {
        toast({
          title: t('void.done', { reference: p.reference }),
          description: t('void.next'),
        });
        onClose();
      },
      onError: (error) => failure(t('void.notDone'), error),
    });

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('void.title', { reference: p.reference })}</DialogTitle>
        <DialogDescription>
          {t('void.intro', {
            count: p.paymentCount,
            amount: formatEtb(p.amount),
            merchant: p.merchantName,
          })}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label htmlFor="void-reason">{t('void.reason')}</Label>
        <Textarea
          id="void-reason"
          autoFocus
          rows={3}
          maxLength={1000}
          placeholder={t('void.reasonExample')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          {t('void.keep')}
        </Button>
        <Button
          variant="destructive"
          disabled={voidIt.isPending || reason.trim().length < 5}
          onClick={submit}
        >
          <ButtonIcon icon={Ban} busy={voidIt.isPending} />
          {t('void.submit')}
        </Button>
      </DialogFooter>
    </>
  );
}
