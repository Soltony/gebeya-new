'use client';

import { Check, FileText, ImageIcon, Loader2, Paperclip, Search, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useRef, useState, type ReactNode } from 'react';
import { buttonClass } from '@/features/storefront/components/ui';
import { cn } from '@/shared/lib/cn';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import { applicantFileUrl } from '../../hooks/use-application';
import { businessDay, maxLengthOf, type AnswerValue, type FieldIssue } from '../../lib/engine';
import { inLocale, type FieldDef } from '../../lib/policy';
import type { ApplicantFile, PublicForm, ResolvedOption } from '../../types';

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** Radio pills up to this many choices; a list to pick from beyond. */
const MAX_PILLS = 6;
/** Several-choice questions get a search box beyond this many choices. */
const SEARCH_FROM = 12;

const control = (invalid: boolean) =>
  cn(
    'w-full rounded-2xl border bg-white px-3.5 text-base text-stone-900 outline-none transition',
    'placeholder:text-stone-400 focus:border-shop-deep focus:ring-4 focus:ring-shop/25',
    'disabled:bg-stone-100 disabled:text-stone-500',
    invalid ? 'border-red-400' : 'border-stone-300',
  );

const pill = (selected: boolean) =>
  cn(
    'inline-flex min-h-11 items-center gap-2 rounded-2xl border px-4 py-2 text-left text-sm font-medium transition',
    'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-shop/30',
    selected
      ? 'border-shop-deep bg-shop-soft text-stone-900'
      : 'border-stone-300 bg-white text-stone-700 hover:border-stone-400',
  );

/** What is wrong with an answer, in the applicant's language. */
export function issueText(issue: FieldIssue, t: Translate, locale: string): string {
  if (issue.code === 'pattern') return inLocale(issue.message, locale) || t('issues.pattern');
  return t(`issues.${issue.code}`, { limit: (issue.limit ?? 0).toLocaleString('en-US') });
}

export interface QuestionProps {
  field: FieldDef;
  value: AnswerValue | undefined;
  onChange: (value: AnswerValue) => void;
  /** Choices of a select or several-choice question. */
  options: ResolvedOption[];
  required: boolean;
  issue: FieldIssue | null;
  /** A reviewer asked the applicant to update this answer. */
  flagged: boolean;
  /** Files uploaded for a file question. */
  files: ApplicantFile[];
  onUpload: (file: File) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  /** A checkbox that links to the merchant terms: they can be read before ticking it. */
  terms?: PublicForm['terms'];
}

/** One question of the application form, as its type asks it. */
export function Question(props: Readonly<QuestionProps>) {
  const t = useTranslations('merchantOnboarding');
  const locale = useLocale();
  const id = useId();
  const { field, issue } = props;
  const error = issue ? issueText(issue, t, locale) : null;
  const help = inLocale(field.help, locale);
  const describedBy = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ');
  const shared = { id, invalid: !!error, describedBy: describedBy || undefined };
  const [readingTerms, setReadingTerms] = useState(false);

  if (field.type === 'checkbox')
    return (
      <div id={`q-${field.key}`} className="scroll-mt-28">
        <div
          className={cn(
            'rounded-2xl border bg-white p-4 transition',
            error ? 'border-red-400' : 'border-stone-300 hover:border-stone-400',
          )}
        >
          <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-stone-800">
            <input
              type="checkbox"
              className="mt-0.5 h-5 w-5 shrink-0 accent-shop-deep"
              checked={props.value === true}
              onChange={(e) => props.onChange(e.target.checked)}
              aria-invalid={!!error}
              aria-describedby={describedBy || undefined}
            />
            <span>{inLocale(field.label, locale)}</span>
          </label>
          {props.terms ? (
            <button
              type="button"
              onClick={() => setReadingTerms(true)}
              className="ml-8 mt-2 inline-flex items-center gap-1.5 rounded-md text-sm font-semibold text-secondary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shop/40"
            >
              <FileText className="h-4 w-4" />
              {t('apply.readTerms')}
            </button>
          ) : null}
        </div>
        <Notes id={id} help={help} error={error} />
        {props.terms ? (
          <TermsDialog
            terms={props.terms}
            open={readingTerms}
            onOpenChange={setReadingTerms}
            onAccept={() => props.onChange(true)}
          />
        ) : null}
      </div>
    );

  const grouped =
    field.type === 'yesno' ||
    field.type === 'multiselect' ||
    field.type === 'file' ||
    (field.type === 'select' && props.options.length <= MAX_PILLS);

  const header = (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="text-sm font-semibold text-stone-900">{inLocale(field.label, locale)}</span>
      {!props.required ? (
        <span className="text-xs font-normal text-stone-500">({t('apply.optional')})</span>
      ) : null}
      {props.flagged ? (
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
          {t('apply.toUpdate')}
        </span>
      ) : null}
    </span>
  );

  return (
    <div id={`q-${field.key}`} className="scroll-mt-28">
      {grouped ? (
        <fieldset aria-describedby={describedBy || undefined}>
          <legend className="mb-2">{header}</legend>
          {help ? <Help id={id} text={help} /> : null}
          <Control {...props} {...shared} t={t} locale={locale} />
        </fieldset>
      ) : (
        <>
          <label htmlFor={id} className="mb-2 block">
            {header}
          </label>
          {help ? <Help id={id} text={help} /> : null}
          <Control {...props} {...shared} t={t} locale={locale} />
        </>
      )}
      <Notes id={id} error={error} />
    </div>
  );
}

function Help({ id, text }: Readonly<{ id: string; text: string }>) {
  return (
    <p id={`${id}-help`} className="-mt-1 mb-2 text-sm text-stone-500">
      {text}
    </p>
  );
}

/** "1. Your information. What you give us…": the numbered lead in bold. */
const NUMBERED_LEAD = /^(\d+\.\s*[^.።]+[.።])\s*([\s\S]*)$/;

/**
 * The merchant terms in full. From the statement that links to them, "I accept"
 * ticks it; elsewhere (`onAccept` absent) they are only read.
 */
export function TermsDialog({
  terms,
  open,
  onOpenChange,
  onAccept,
}: Readonly<{
  terms: NonNullable<PublicForm['terms']>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAccept?: () => void;
}>) {
  const t = useTranslations('merchantOnboarding.apply');
  const locale = useLocale();
  const paragraphs = inLocale(terms.body, locale)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(44rem,90dvh)] w-[calc(100%-2rem)] max-w-xl flex-col gap-0 overflow-hidden rounded-3xl border-0 bg-white p-0 sm:rounded-3xl">
        <DialogHeader className="border-b border-stone-100 px-6 pb-4 pt-6 text-left">
          <DialogTitle className="pr-6 text-xl font-extrabold text-stone-900">
            {inLocale(terms.title, locale) || t('termsTitle')}
          </DialogTitle>
          <DialogDescription className="sr-only">{t('termsDescription')}</DialogDescription>
        </DialogHeader>
        <div className="flex-1 space-y-3 overflow-y-auto px-6 py-5 text-sm leading-relaxed text-stone-700">
          {paragraphs.map((paragraph, i) => {
            const lead = NUMBERED_LEAD.exec(paragraph);
            return (
              <p key={i} className="whitespace-pre-line">
                {lead ? (
                  <>
                    <strong className="font-semibold text-stone-900">{lead[1]}</strong> {lead[2]}
                  </>
                ) : (
                  paragraph
                )}
              </p>
            );
          })}
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-stone-100 px-6 py-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            className={cn(buttonClass.ghost, 'h-11')}
            onClick={() => onOpenChange(false)}
          >
            {t('termsClose')}
          </button>
          {onAccept ? (
            <button
              type="button"
              className={cn(buttonClass.primary, 'h-11')}
              onClick={() => {
                onAccept();
                onOpenChange(false);
              }}
            >
              <Check className="h-4 w-4" />
              {t('termsAccept')}
            </button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Notes({ id, help, error }: Readonly<{ id: string; help?: string; error: string | null }>) {
  return (
    <>
      {help ? (
        <p id={`${id}-help`} className="mt-1.5 text-sm text-stone-500">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm font-medium text-red-600">
          {error}
        </p>
      ) : null}
    </>
  );
}

type ControlProps = QuestionProps & {
  id: string;
  invalid: boolean;
  describedBy: string | undefined;
  t: Translate;
  locale: string;
};

function Control(props: Readonly<ControlProps>): ReactNode {
  const { field, value, onChange, id, invalid, describedBy, t, locale } = props;
  const aria = { 'aria-invalid': invalid, 'aria-describedby': describedBy };
  const placeholder = inLocale(field.placeholder, locale) || undefined;
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';

  switch (field.type) {
    case 'textarea': {
      const max = maxLengthOf(field);
      return (
        <div>
          <textarea
            id={id}
            rows={4}
            maxLength={max}
            placeholder={placeholder}
            value={text}
            onChange={(e) => onChange(e.target.value)}
            className={cn(control(invalid), 'min-h-28 py-3 leading-relaxed')}
            {...aria}
          />
          <p className="mt-1 text-right text-xs tabular-nums text-stone-400">
            {text.length}/{max}
          </p>
        </div>
      );
    }
    case 'number':
    case 'money':
      return (
        <div className="relative">
          <input
            id={id}
            type="text"
            inputMode={field.integer ? 'numeric' : 'decimal'}
            placeholder={placeholder}
            value={text}
            onChange={(e) => onChange(e.target.value.replace(/[^\d.,-]/g, ''))}
            className={cn(control(invalid), 'h-12 tabular-nums', field.type === 'money' && 'pr-16')}
            {...aria}
          />
          {field.type === 'money' ? (
            <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-semibold text-stone-500">
              {t('apply.currency')}
            </span>
          ) : null}
        </div>
      );
    case 'date': {
      const today = businessDay();
      return (
        <input
          id={id}
          type="date"
          value={text}
          min={field.dateLimit === 'future' ? today : undefined}
          max={field.dateLimit === 'past' ? today : undefined}
          onChange={(e) => onChange(e.target.value)}
          className={cn(control(invalid), 'h-12')}
          {...aria}
        />
      );
    }
    case 'select':
      return props.options.length <= MAX_PILLS ? (
        <Pills {...props} />
      ) : (
        <select
          id={id}
          value={text}
          onChange={(e) => onChange(e.target.value || null)}
          className={cn(control(invalid), 'h-12 pr-10')}
          {...aria}
        >
          <option value="">{t('apply.choose')}</option>
          {props.options.map((option) => (
            <option key={option.value} value={option.value}>
              {inLocale(option.label, locale)}
            </option>
          ))}
        </select>
      );
    case 'multiselect':
      return <ManyChoices {...props} />;
    case 'yesno':
      return (
        <div role="radiogroup" className="flex gap-2">
          {[true, false].map((choice) => (
            <button
              key={String(choice)}
              type="button"
              role="radio"
              aria-checked={value === choice}
              onClick={() => onChange(choice)}
              className={cn(pill(value === choice), 'min-w-24 justify-center')}
            >
              {value === choice ? <Check className="h-4 w-4" /> : null}
              {choice ? t('apply.yes') : t('apply.no')}
            </button>
          ))}
        </div>
      );
    case 'file':
      return <Files {...props} />;
    default: {
      const kind =
        field.type === 'email'
          ? { type: 'email', inputMode: 'email' as const, autoComplete: 'email' }
          : field.type === 'phone'
            ? { type: 'tel', inputMode: 'tel' as const, autoComplete: 'tel' }
            : field.type === 'url'
              ? { type: 'url', inputMode: 'url' as const, autoComplete: 'url' }
              : field.key === 'accountNumber'
                ? { type: 'text', inputMode: 'numeric' as const, autoComplete: 'off' }
                : { type: 'text', inputMode: 'text' as const, autoComplete: 'off' };
      return (
        <input
          id={id}
          {...kind}
          maxLength={field.key === 'accountNumber' ? 13 : maxLengthOf(field)}
          placeholder={placeholder}
          value={text}
          onChange={(e) => onChange(e.target.value)}
          className={cn(control(invalid), 'h-12')}
          dir={field.type === 'email' || field.type === 'url' ? 'ltr' : undefined}
          {...aria}
        />
      );
    }
  }
}

function Pills({ options, value, onChange, locale }: Readonly<ControlProps>) {
  return (
    <div role="radiogroup" className="flex flex-wrap gap-2">
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(selected ? null : option.value)}
            className={pill(selected)}
          >
            {selected ? <Check className="h-4 w-4 shrink-0" /> : null}
            {inLocale(option.label, locale)}
          </button>
        );
      })}
    </div>
  );
}

function ManyChoices({ field, options, value, onChange, t, locale }: Readonly<ControlProps>) {
  const [query, setQuery] = useState('');
  const chosen = Array.isArray(value) ? value : [];
  if (options.length === 0) return <p className="text-sm text-stone-500">{t('apply.noChoices')}</p>;
  const needle = query.trim().toLowerCase();
  const shown = needle
    ? options.filter(
        (o) =>
          chosen.includes(o.value) ||
          inLocale(o.label, locale).toLowerCase().includes(needle) ||
          o.label.en.toLowerCase().includes(needle),
      )
    : options;
  const toggle = (option: string) =>
    onChange(chosen.includes(option) ? chosen.filter((v) => v !== option) : [...chosen, option]);
  return (
    <div className="space-y-3">
      {options.length > SEARCH_FROM ? (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('apply.search')}
            aria-label={`${t('apply.search')}: ${inLocale(field.label, locale)}`}
            className={cn(control(false), 'h-11 pl-10')}
          />
        </div>
      ) : null}
      <div className="flex max-h-80 flex-wrap gap-2 overflow-y-auto p-0.5">
        {shown.map((option) => {
          const selected = chosen.includes(option.value);
          return (
            <button
              key={option.value}
              type="button"
              role="checkbox"
              aria-checked={selected}
              onClick={() => toggle(option.value)}
              className={pill(selected)}
            >
              <span
                className={cn(
                  'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                  selected ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-400',
                )}
              >
                {selected ? <Check className="h-3 w-3" /> : null}
              </span>
              {inLocale(option.label, locale)}
            </button>
          );
        })}
      </div>
      {chosen.length ? (
        <p className="text-xs text-stone-500">{t('apply.selected', { count: chosen.length })}</p>
      ) : null}
    </div>
  );
}

function Files({
  field,
  files,
  onUpload,
  onRemove,
  t,
  describedBy,
  invalid,
}: Readonly<ControlProps>) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const accept = field.accept
    .map((kind) => (kind === 'pdf' ? 'application/pdf,.pdf' : 'image/jpeg,image/png,image/webp'))
    .join(',');
  const types = field.accept.map((kind) => (kind === 'pdf' ? t('apply.pdf') : t('apply.photo')));
  const room = field.maxFiles - files.length;

  const choose = async (list: FileList | null) => {
    const picked = list ? [...list].slice(0, Math.max(0, room)) : [];
    for (const file of picked) {
      setBusy('upload');
      try {
        await onUpload(file);
      } catch {
        // The page shows why (the upload hook's error).
      } finally {
        setBusy(null);
      }
    }
    if (input.current) input.current.value = '';
  };

  return (
    <div className="space-y-2">
      {files.map((file) => (
        <div
          key={file.id}
          className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-shop-soft text-shop-deep">
            {file.contentType === 'application/pdf' ? (
              <FileText className="h-5 w-5" />
            ) : (
              <ImageIcon className="h-5 w-5" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-stone-900">
              {file.fileName}
            </span>
            <span className="text-xs text-stone-500">{formatSize(file.size)}</span>
          </span>
          <a
            href={applicantFileUrl(file.id)}
            target="_blank"
            rel="noreferrer"
            className="rounded-full px-3 py-1.5 text-sm font-semibold text-secondary hover:bg-stone-100"
          >
            {t('apply.view')}
          </a>
          <button
            type="button"
            onClick={() => {
              setBusy(file.id);
              void onRemove(file.id).finally(() => setBusy(null));
            }}
            disabled={busy !== null}
            aria-label={`${t('apply.remove')}: ${file.fileName}`}
            className="flex h-9 w-9 items-center justify-center rounded-full text-stone-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
          >
            {busy === file.id ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <X className="h-4 w-4" />
            )}
          </button>
        </div>
      ))}
      {room > 0 ? (
        <div
          className={cn(
            'flex flex-wrap items-center gap-3 rounded-2xl border border-dashed bg-white/60 p-3',
            invalid ? 'border-red-400' : 'border-stone-300',
          )}
        >
          <input
            ref={input}
            type="file"
            accept={accept}
            multiple={room > 1}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => void choose(e.target.files)}
          />
          <button
            type="button"
            className={cn(buttonClass.outline, 'h-10 px-4')}
            onClick={() => input.current?.click()}
            disabled={busy !== null}
            aria-describedby={describedBy}
          >
            {busy === 'upload' ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> {t('apply.uploading')}
              </>
            ) : (
              <>
                <Paperclip className="h-4 w-4" />
                {files.length ? t('apply.uploadAnother') : t('apply.upload')}
              </>
            )}
          </button>
          <span className="text-xs text-stone-500">
            {t('apply.fileTypes', { types: types.join(' / '), size: field.maxSizeMb })}
          </span>
        </div>
      ) : null}
    </div>
  );
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
