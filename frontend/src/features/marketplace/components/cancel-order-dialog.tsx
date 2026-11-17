'use client';

/* Moved from gebeya/src/app/admin/merchants/orders/cancel-order-dialog.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/shared/shadcn/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { Textarea } from '@/shared/shadcn/textarea';

type CancelOrderDialogProps = {
  open: boolean;
  orderId: string;
  /** Paid online already (web shop "Buy now"): cancelling means the customer is refunded. */
  paidAmount?: string | null;
  isSubmitting: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: string) => void;
};

const DEFAULT_REASON = 'Item not available';

export default function CancelOrderDialog({
  open,
  orderId,
  paidAmount,
  isSubmitting,
  onOpenChange,
  onConfirm,
}: CancelOrderDialogProps) {
  const t = useTranslations('marketplace.cancelOrderDialog');
  const [reasonType, setReasonType] = useState(DEFAULT_REASON);
  const [customReason, setCustomReason] = useState('');

  useEffect(() => {
    if (!open) {
      return;
    }

    setReasonType(DEFAULT_REASON);
    setCustomReason('');
  }, [open, orderId]);

  const resolvedReason = useMemo(
    () => (reasonType === 'Other' ? customReason.trim() : reasonType),
    [customReason, reasonType],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('cancelOrder')}</DialogTitle>
          <DialogDescription>{t('cancelingOrderWillNotify', { orderId })}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {paidAmount ? (
            <p
              role="alert"
              className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
            >
              {t('theCustomerAlreadyPaid', { paidAmount })}
            </p>
          ) : null}
          <div className="space-y-1.5">
            <label className="text-sm font-medium">{t('reasonForCancellation')}</label>
            <Select value={reasonType} onValueChange={setReasonType}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Item not available">{t('itemNotAvailable')}</SelectItem>
                <SelectItem value="Out of stock">{t('outOfStock')}</SelectItem>
                <SelectItem value="Item discontinued">{t('itemDiscontinued')}</SelectItem>
                <SelectItem value="Price changed">{t('priceChanged')}</SelectItem>
                <SelectItem value="Other">{t('otherCustomReason')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {reasonType === 'Other' ? (
            <Textarea
              placeholder={t('enterCustomReason')}
              value={customReason}
              onChange={(event) => setCustomReason(event.target.value)}
              rows={3}
            />
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            {t('goBack')}
          </Button>
          <Button
            variant="destructive"
            onClick={() => onConfirm(resolvedReason || DEFAULT_REASON)}
            disabled={isSubmitting || !resolvedReason}
          >
            {isSubmitting ? t('cancelling') : t('cancelOrder')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
