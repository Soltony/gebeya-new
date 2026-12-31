'use client';

import { useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';
import { badgeVariants } from '@/shared/shadcn/badge';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent } from '@/shared/shadcn/card';
import { Input } from '@/shared/shadcn/input';
import { cn } from '@/shared/gebeya/lib/utils';
import {
  lineStateLabel,
  LINE_STATE_STYLES,
  settlementStatusLabel,
  SETTLEMENT_STATUS_STYLES,
  formatEtb,
} from '../lib/format';
import type { Period } from '../hooks/use-settlements';
import type { LineState, SettlementStatus } from '../types';

/** The kit's badge as a <span>, so it can sit inside text and table cells. */
export function Pill({
  variant = 'outline',
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & {
  variant?: 'default' | 'secondary' | 'destructive' | 'outline';
}) {
  return (
    <span className={cn(badgeVariants({ variant }), 'whitespace-nowrap', className)} {...props} />
  );
}

export function StateBadge({ state }: Readonly<{ state: LineState }>) {
  const t = useTranslations('discountSettlements.shared');
  return <Pill className={LINE_STATE_STYLES[state]}>{lineStateLabel(state, t)}</Pill>;
}

export function StatusBadge({ status }: Readonly<{ status: SettlementStatus }>) {
  const t = useTranslations('discountSettlements.shared');
  return (
    <Pill className={SETTLEMENT_STATUS_STYLES[status]}>{settlementStatusLabel(status, t)}</Pill>
  );
}

/** One figure: an amount with what it counts. */
export function Stat({
  label,
  amount,
  note,
  tone,
  onClick,
}: Readonly<{
  label: string;
  amount: number;
  note?: ReactNode;
  tone?: 'primary' | 'warning' | 'success' | 'muted';
  onClick?: () => void;
}>) {
  const body = (
    <CardContent className="p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          'mt-1 text-xl font-semibold tabular-nums',
          tone === 'warning' && 'text-amber-700',
          tone === 'success' && 'text-emerald-700',
          tone === 'muted' && 'text-muted-foreground',
        )}
      >
        {formatEtb(amount)}
      </p>
      {note ? <p className="mt-0.5 text-xs text-muted-foreground">{note}</p> : null}
    </CardContent>
  );
  return (
    <Card className={cn(tone === 'primary' && 'border-primary/60 bg-primary/5')}>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="h-full w-full rounded-lg text-left transition-colors hover:bg-muted/40"
        >
          {body}
        </button>
      ) : (
        body
      )}
    </Card>
  );
}

/** From … to (inclusive days); empty means all time. `label` says of what, orders placed by default. */
export function PeriodFilter({
  period,
  today,
  onChange,
  label,
}: Readonly<{
  period: Period;
  today: string;
  onChange: (period: Period) => void;
  label?: string;
}>) {
  const t = useTranslations('discountSettlements.shared');
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonth = (() => {
    const [year, month] = today.split('-').map(Number) as [number, number];
    const start = new Date(Date.UTC(year, month - 2, 1));
    const end = new Date(Date.UTC(year, month - 1, 0));
    return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
  })();
  const presets: Array<{ label: string; from?: string; to?: string }> = [
    { label: t('allTime') },
    { label: t('thisMonth'), from: monthStart, to: today },
    { label: t('lastMonth'), ...lastMonth },
  ];
  const active = (p: { from?: string; to?: string }) =>
    (p.from ?? '') === (period.from ?? '') && (p.to ?? '') === (period.to ?? '');

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">{label ?? t('ordersPlaced')}</span>
      <Input
        type="date"
        aria-label={t('from')}
        className="h-9 w-[150px]"
        max={period.to || today}
        value={period.from ?? ''}
        onChange={(e) => onChange({ ...period, from: e.target.value || undefined })}
      />
      <span className="text-sm text-muted-foreground">{t('to')}</span>
      <Input
        type="date"
        aria-label={t('to2')}
        className="h-9 w-[150px]"
        min={period.from}
        max={today}
        value={period.to ?? ''}
        onChange={(e) => onChange({ ...period, to: e.target.value || undefined })}
      />
      <div className="flex flex-wrap gap-1">
        {presets.map((preset) => (
          <Button
            key={preset.label}
            type="button"
            size="sm"
            variant={active(preset) ? 'secondary' : 'ghost'}
            onClick={() => onChange({ ...period, from: preset.from, to: preset.to })}
          >
            {preset.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** A filter shown as a removable chip. */
export function FilterChip({ label, onClear }: Readonly<{ label: string; onClear: () => void }>) {
  const t = useTranslations('discountSettlements.shared');
  return (
    <span className="inline-flex items-center gap-1 rounded-full border bg-muted/40 py-0.5 pl-3 pr-1 text-xs">
      {label}
      <button
        type="button"
        aria-label={t('removeFilter', { label })}
        className="rounded-full p-0.5 hover:bg-muted"
        onClick={onClear}
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: Readonly<{ page: number; pageSize: number; total: number; onPage: (page: number) => void }>) {
  const t = useTranslations('discountSettlements.shared');
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
      <span>
        {t('of', {
          value: (page - 1) * pageSize + 1,
          total: Math.min(total, page * pageSize),
          total2: total,
        })}
      </span>
      <Button
        variant="outline"
        size="icon"
        className="h-8 w-8"
        aria-label={t('previousPage')}
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        className="h-8 w-8"
        aria-label={t('nextPage')}
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
}

/** A label and value pair in the detail panel. */
export function Fact({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}
