'use client';

import { useTranslations } from 'next-intl';
import type { HTMLAttributes, ReactNode } from 'react';
import { badgeVariants } from '@/shared/shadcn/badge';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import { Textarea } from '@/shared/shadcn/textarea';
import { cn } from '@/shared/gebeya/lib/utils';
import type { Localized } from '../../lib/policy';
import type { ApplicationStatus } from '../../types';
import { intlLocale } from '@/shared/lib/format';

/** The kit's badge as a <span>, so it can sit inside text, buttons and summaries. */
export function Pill({
  variant,
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & {
  variant?: 'default' | 'secondary' | 'destructive' | 'outline';
}) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  DRAFT: 'Draft',
  IN_REVIEW: 'In review',
  INFO_REQUESTED: 'Information requested',
  APPROVAL_PENDING: 'Awaiting approval',
  APPROVED: 'Approved',
  DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn',
};

const STATUS_STYLES: Record<ApplicationStatus, string> = {
  DRAFT: 'border-stone-300 bg-stone-50 text-stone-700',
  IN_REVIEW: 'border-sky-300 bg-sky-50 text-sky-800',
  INFO_REQUESTED: 'border-amber-300 bg-amber-50 text-amber-900',
  APPROVAL_PENDING: 'border-violet-300 bg-violet-50 text-violet-800',
  APPROVED: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  DECLINED: 'border-red-300 bg-red-50 text-red-800',
  WITHDRAWN: 'border-stone-300 bg-white text-stone-500',
};

export function StatusBadge({ status }: Readonly<{ status: ApplicationStatus }>) {
  const tLabels = useTranslations('merchantOnboarding.labels');
  return (
    <Pill variant="outline" className={cn('whitespace-nowrap', STATUS_STYLES[status])}>
      {tLabels(`status.${status}`)}
    </Pill>
  );
}

export const OUTCOME_LABELS = {
  PASS: 'Meets the criteria',
  REVIEW: 'Needs a closer look',
  DECLINE: 'Fails a requirement',
} as const;

const OUTCOME_STYLES = {
  PASS: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  REVIEW: 'border-amber-300 bg-amber-50 text-amber-900',
  DECLINE: 'border-red-300 bg-red-50 text-red-800',
} as const;

/** The latest evaluation's verdict, with the score when scoring is on. */
export function OutcomeBadge({
  outcome,
  score,
  maxScore,
}: Readonly<{
  outcome: keyof typeof OUTCOME_LABELS | null;
  score?: number | null;
  maxScore?: number | null;
}>) {
  const tLabels = useTranslations('merchantOnboarding.labels');
  const t = useTranslations('merchantOnboarding.shared');
  if (!outcome) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Pill variant="outline" className={cn('whitespace-nowrap', OUTCOME_STYLES[outcome])}>
        {tLabels(`outcome.${outcome}`)}
      </Pill>
      {score != null ? (
        <span className="text-xs tabular-nums text-muted-foreground">
          {t('pts', { score, value: maxScore != null ? ` / ${maxScore}` : '' })}
        </span>
      ) : null}
    </span>
  );
}

/** A labelled setting with an optional explanation under it. */
export function Setting({
  label,
  hint,
  htmlFor,
  children,
  className,
}: Readonly<{
  label: string;
  hint?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}>) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** English (required) and Amharic (falls back to English) side by side. */
export function LocalizedInput({
  label,
  value,
  onChange,
  multiline,
  required,
  hint,
  rows = 3,
}: Readonly<{
  label: string;
  value: Localized;
  onChange: (value: Localized) => void;
  multiline?: boolean;
  required?: boolean;
  hint?: ReactNode;
  rows?: number;
}>) {
  const t = useTranslations('merchantOnboarding.shared');
  const Field = multiline ? Textarea : Input;
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">
        {label}
        {required ? null : (
          <span className="font-normal text-muted-foreground"> {t('optional')}</span>
        )}
      </legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field
          aria-label={t('english2', { label })}
          placeholder={t('english')}
          value={value.en}
          rows={multiline ? rows : undefined}
          onChange={(e) => onChange({ ...value, en: e.target.value })}
        />
        <Field
          aria-label={t('amharic', { label })}
          placeholder={t('optionalEnglishIsShown')}
          value={value.am}
          rows={multiline ? rows : undefined}
          lang="am"
          onChange={(e) => onChange({ ...value, am: e.target.value })}
        />
      </div>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </fieldset>
  );
}

/** A number input that holds null when empty. */
export function NumberField({
  value,
  onChange,
  placeholder,
  min,
  step,
  id,
  className,
}: Readonly<{
  value: number | null;
  onChange: (value: number | null) => void;
  placeholder?: string;
  min?: number;
  step?: number;
  id?: string;
  className?: string;
}>) {
  return (
    <Input
      id={id}
      type="number"
      inputMode="decimal"
      min={min}
      step={step}
      placeholder={placeholder}
      className={className}
      value={value ?? ''}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw === '') return onChange(null);
        const n = Number(raw);
        if (Number.isFinite(n)) onChange(n);
      }}
    />
  );
}

export const formatDateTime = (iso: string | null | undefined, locale = 'en') =>
  iso
    ? new Date(iso).toLocaleString(locale === 'en' ? 'en-GB' : intlLocale(locale), {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
