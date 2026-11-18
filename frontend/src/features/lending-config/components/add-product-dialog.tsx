'use client';

/* Moved from gebeya/src/components/loan/add-product-dialog.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from '@/shared/shadcn/dialog';
import { Button } from '@/shared/shadcn/button';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import { Textarea } from '@/shared/shadcn/textarea';
import { Briefcase, Home, PersonStanding, type LucideIcon, Upload } from 'lucide-react';
import { cn } from '@/shared/gebeya/lib/utils';
import type { LoanProduct } from '@/shared/gebeya/lib/types';
import { checkFileName } from '@/shared/lib/file-names';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';

interface AddProductDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Resolves true once the product is submitted; on false the dialog stays open with its entries. */
  onAddProduct: (
    product: Omit<
      LoanProduct,
      'id' | 'status' | 'serviceFee' | 'dailyFee' | 'penaltyRules' | 'providerId'
    >,
  ) => Promise<boolean>;
}

/** What is wrong with a product's amount range (as the form holds it), or null. */
export function loanRangeError(
  minLoan: number,
  maxLoan: number,
  t: (key: 'amountNegative' | 'minAboveMax') => string,
): string | null {
  if (minLoan < 0 || maxLoan < 0) return t('amountNegative');
  if (minLoan > maxLoan) return t('minAboveMax');
  return null;
}

const ICON_EXTENSIONS = ['svg', 'png', 'jpg', 'jpeg'];

const icons: { name: string; component: LucideIcon }[] = [
  { name: 'PersonStanding', component: PersonStanding },
  { name: 'Home', component: Home },
  { name: 'Briefcase', component: Briefcase },
];

export function AddProductDialog({ isOpen, onClose, onAddProduct }: AddProductDialogProps) {
  const t = useTranslations('lendingConfig.addProductDialog');
  const [productName, setProductName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedIconName, setSelectedIconName] = useState(icons[0]!.name);
  const [minLoan, setMinLoan] = useState('');
  const [maxLoan, setMaxLoan] = useState('');
  const [duration, setDuration] = useState('30');
  const [installments, setInstallments] = useState('');
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleCustomIconUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const nameError = file ? checkFileName(file.name, ICON_EXTENSIONS) : null;
    if (nameError) {
      alert(nameError);
    } else if (
      file &&
      (file.type === 'image/svg+xml' || file.type === 'image/png' || file.type === 'image/jpeg')
    ) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        setSelectedIconName(result);
      };
      reader.readAsDataURL(file);
    } else {
      alert(t('pleaseSelectAnSvg'));
    }
  };

  const handleSelectIcon = (name: string) => {
    setSelectedIconName(name);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (productName.trim() === '' || submitting) return;

    const parsedMin = parseFloat(minLoan) || 0;
    const parsedMax = parseFloat(maxLoan) || 0;
    const problem = loanRangeError(parsedMin, parsedMax, t);
    setRangeError(problem);
    if (problem) return;

    const parsedDuration = parseInt(duration);
    const parsedInstallments = installments === '' ? null : Number(installments);
    const computedIntervalDays =
      parsedInstallments &&
      parsedInstallments > 0 &&
      (isNaN(parsedDuration) ? 0 : parsedDuration) > 0
        ? Math.floor((isNaN(parsedDuration) ? 0 : parsedDuration) / parsedInstallments)
        : null;

    setSubmitting(true);
    let submitted = false;
    try {
      submitted = await onAddProduct({
        name: productName,
        description,
        icon: selectedIconName,
        minLoan: parsedMin,
        maxLoan: parsedMax,
        duration: isNaN(parsedDuration) ? 30 : parsedDuration,
        installments: parsedInstallments,
        repaymentIntervalDays: computedIntervalDays,
        penaltyPerInstallment: parsedInstallments ? true : null,
      } as any);
    } finally {
      setSubmitting(false);
    }
    // Refused (the reason is shown as a toast): the entries stay to be corrected.
    if (!submitted) return;

    // Reset form
    setProductName('');
    setDescription('');
    setSelectedIconName(icons[0]!.name);
    setMinLoan('');
    setMaxLoan('');
    setDuration('30');
    setInstallments('');
    setRangeError(null);

    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('addNewLoanProduct')}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="grid gap-4 py-4">
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="product-name" className="text-right">
              {t('name')}
            </Label>
            <Input
              id="product-name"
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              className="col-span-3"
              required
            />
          </div>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="description" className="text-right">
              {t('description')}
            </Label>
            <Textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="col-span-3"
            />
          </div>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{t('icon')}</Label>
            <div className="col-span-3 flex space-x-2">
              {icons.map(({ name, component: Icon }) => (
                <Button
                  key={name}
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => handleSelectIcon(name)}
                  className={cn('h-12 w-12', selectedIconName === name && 'ring-2 ring-primary')}
                >
                  <Icon className="h-6 w-6" />
                </Button>
              ))}
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                  'h-12 w-12',
                  selectedIconName.startsWith('data:image/') && 'ring-2 ring-primary',
                )}
              >
                {selectedIconName.startsWith('data:image/') ? (
                  <img src={selectedIconName} alt={t('customIcon')} className="h-6 w-6" />
                ) : (
                  <Upload className="h-6 w-6" />
                )}
              </Button>
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                accept="image/svg+xml,image/png,image/jpeg"
                onChange={handleCustomIconUpload}
              />
            </div>
          </div>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="min-loan" className="text-right">
              {t('minLoan')}
            </Label>
            <Input
              id="min-loan"
              type="number"
              value={minLoan}
              onChange={(e) => {
                setMinLoan(e.target.value);
                setRangeError(null);
              }}
              className="col-span-3"
              aria-invalid={!!rangeError}
              aria-describedby={rangeError ? 'loan-range-error' : undefined}
              required
            />
          </div>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="max-loan" className="text-right">
              {t('maxLoan')}
            </Label>
            <Input
              id="max-loan"
              type="number"
              value={maxLoan}
              onChange={(e) => {
                setMaxLoan(e.target.value);
                setRangeError(null);
              }}
              className="col-span-3"
              aria-invalid={!!rangeError}
              aria-describedby={rangeError ? 'loan-range-error' : undefined}
              required
            />
            {rangeError ? (
              <p
                id="loan-range-error"
                role="alert"
                className="col-span-3 col-start-2 -mt-2 text-sm font-medium text-destructive"
              >
                {rangeError}
              </p>
            ) : null}
          </div>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="duration" className="text-right">
              {t('durationDays')}
            </Label>
            <Input
              id="duration"
              type="number"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="col-span-3"
              required
            />
          </div>
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="installments" className="text-right">
              {t('installments')}
            </Label>
            <Input
              id="installments"
              type="number"
              value={installments}
              onChange={(e) => setInstallments(e.target.value)}
              className="col-span-3"
              placeholder={t('eG4Leave')}
            />
          </div>
          {installments && Number(installments) > 0 && (
            <div className="grid grid-cols-4 items-center gap-4">
              <Label className="text-right">{t('repaymentInterval')}</Label>
              <div className="col-span-3 text-sm text-muted-foreground">
                {t('everyDays', {
                  value: Math.floor((Number(duration) || 0) / Number(installments)) || 0,
                })}
              </div>
            </div>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={submitting}>
              {t('submitForApproval')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
