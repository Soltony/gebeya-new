'use client';

import { useTranslations } from 'next-intl';
import { Download, Loader2, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Pill } from '@/features/discount-settlements/components/shared';
import { Button } from '@/shared/shadcn/button';
import { TableCell, TableRow } from '@/shared/shadcn/table';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { cn } from '@/shared/gebeya/lib/utils';
import { errorMessage, formatEtb, PAYMENT_STATE_STYLES } from '../lib/format';
import type { PaymentState } from '../types';

export function StateBadge({ state }: Readonly<{ state: PaymentState }>) {
  const t = useTranslations('merchantPayouts.state');
  return <Pill className={PAYMENT_STATE_STYLES[state]}>{t(state)}</Pill>;
}

/** Marks what was paid on YagoutPay's sandbox. */
export function TestPill() {
  const t = useTranslations('merchantPayouts.common');
  return (
    <Pill className="border-dashed border-amber-400 bg-amber-50 text-amber-900">{t('test')}</Pill>
  );
}

/** An amount in a table; a dash when there is none. */
export function MoneyCell({ amount, className }: Readonly<{ amount: number; className?: string }>) {
  return (
    <TableCell className={cn('whitespace-nowrap text-right tabular-nums', className)}>
      {amount ? formatEtb(amount) : '—'}
    </TableCell>
  );
}

/** A table's rows, or the one row that says they are loading, failed or none. */
export function Rows({
  query,
  columns,
  none,
  children,
}: Readonly<{
  query: { isLoading: boolean; isError: boolean; error: unknown };
  columns: number;
  none: string;
  children: ReactNode[];
}>) {
  const t = useTranslations('merchantPayouts.common');
  if (!query.isLoading && !query.isError && children.length) return children;
  return (
    <TableRow>
      <TableCell
        colSpan={columns}
        className={cn(
          'py-10 text-center',
          query.isError ? 'text-destructive' : 'text-muted-foreground',
        )}
      >
        {query.isLoading ? (
          <Loader2 className="mx-auto h-5 w-5 animate-spin" />
        ) : query.isError ? (
          errorMessage(query.error, t('pleaseTryAgain'))
        ) : (
          none
        )}
      </TableCell>
    </TableRow>
  );
}

/** A button's icon, turning while the button's work is under way. */
export function ButtonIcon({
  icon: Icon,
  busy = false,
}: Readonly<{ icon: LucideIcon; busy?: boolean }>) {
  return busy ? (
    <Loader2 className="mr-1 h-4 w-4 animate-spin" />
  ) : (
    <Icon className="mr-1 h-4 w-4" />
  );
}

/** Tells that something did not work, and why. */
export function useFailure() {
  const t = useTranslations('merchantPayouts.common');
  const { toast } = useToast();
  return (title: string, error: unknown) =>
    toast({
      title,
      description: errorMessage(error, t('pleaseTryAgain')),
      variant: 'destructive',
    });
}

/** Downloads an Excel file the server builds. */
export function DownloadButton({
  label,
  download,
  size,
}: Readonly<{ label: string; download: () => Promise<unknown>; size?: 'sm' }>) {
  const t = useTranslations('merchantPayouts.common');
  const failure = useFailure();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await download();
    } catch (error) {
      failure(t('noExport'), error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="outline" size={size} onClick={run} disabled={busy}>
      <ButtonIcon icon={Download} busy={busy} /> {label}
    </Button>
  );
}
