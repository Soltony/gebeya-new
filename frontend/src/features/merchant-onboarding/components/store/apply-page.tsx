'use client';

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  CloudOff,
  Loader2,
  MessageSquareText,
  Pencil,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { buttonClass, cardClass } from '@/features/storefront/components/ui';
import { storeErrorMessage } from '@/features/storefront/lib/store-errors';
import { cn } from '@/shared/lib/cn';
import {
  useRemoveFile,
  useSaveAnswers,
  useSubmitApplication,
  useUploadFile,
} from '../../hooks/use-application';
import {
  businessDay,
  isMissing,
  validateAnswers,
  type AnswerValue,
  type Answers,
  type FieldIssue,
} from '../../lib/engine';
import { fileAnswersOf, optionValuesOf, refusalOf, withoutFiles } from '../../lib/form-helpers';
import { inLocale, type FieldDef, type Localized } from '../../lib/policy';
import type { ApplicantApplication, PublicForm, ResolvedOption } from '../../types';
import { Question } from './question';

const AUTOSAVE_MS = 1000;
type SaveState = 'idle' | 'saving' | 'saved' | 'error';

/**
 * The application form inside the sell page's registration card (/store/sell):
 * one section per step after the phone step, then a review. Answers are saved
 * a moment after the applicant stops typing; submitting hands back to the page,
 * which then shows the application's status.
 */
export function ApplicationWizard({
  form,
  application,
  initial,
  phoneStep,
  onSubmitted,
}: Readonly<{
  form: PublicForm;
  application: ApplicantApplication | null;
  initial: Answers;
  /** The first step's label, shown as done: the phone the applicant verified. */
  phoneStep: string;
  onSubmitted: () => void;
}>) {
  const t = useTranslations('merchantOnboarding');
  const tStore = useTranslations('storefront');
  const locale = useLocale();
  const save = useSaveAnswers();
  const upload = useUploadFile();
  const remove = useRemoveFile();
  const submit = useSubmitApplication();

  const [answers, setAnswers] = useState<Answers>(initial);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [step, setStep] = useState(0);
  const [checkedSteps, setCheckedSteps] = useState<ReadonlySet<number>>(new Set());
  const [serverIssues, setServerIssues] = useState<FieldIssue[]>([]);
  const [declineReasons, setDeclineReasons] = useState<Localized[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const today = useMemo(() => businessDay(), []);

  const files = useMemo(() => application?.files ?? [], [application]);
  const merged = useMemo(
    () => ({ ...answers, ...fileAnswersOf(form.fields, files) }),
    [answers, files, form.fields],
  );
  const options = useMemo(() => optionValuesOf(form.choices), [form.choices]);
  const { state, issues } = useMemo(
    () => validateAnswers(form, merged, { today, options }),
    [form, merged, today, options],
  );
  const steps = useMemo(
    () =>
      form.sections
        .map((section) => ({
          section,
          fields: state.visible.filter((f) => f.section === section.id),
        }))
        .filter((s) => s.fields.length > 0),
    [form.sections, state.visible],
  );
  const reviewIndex = steps.length;
  const current = Math.min(step, reviewIndex);
  const stepOf = useCallback(
    (key: string) => steps.findIndex((s) => s.fields.some((f) => f.key === key)),
    [steps],
  );
  const allIssues = useMemo(
    () => [...issues, ...serverIssues.filter((s) => !issues.some((i) => i.key === s.key))],
    [issues, serverIssues],
  );
  const issueOf = (key: string): FieldIssue | null =>
    checkedSteps.has(stepOf(key)) ? (allIssues.find((i) => i.key === key) ?? null) : null;
  const requested = new Set(application?.requestedFields ?? []);

  // Answers are saved a moment after the applicant stops typing.
  const saveAsync = save.mutateAsync;
  const latest = useRef(answers);
  useEffect(() => {
    latest.current = answers;
  }, [answers]);
  const persist = useCallback(async () => {
    setSaveState('saving');
    try {
      await saveAsync(withoutFiles(latest.current, form.fields));
      setSaveState('saved');
    } catch (e) {
      setSaveState('error');
      throw e;
    }
  }, [saveAsync, form.fields]);
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => void persist().catch(() => undefined), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [answers, dirty, persist]);

  const change = (key: string, value: AnswerValue) => {
    setDirty(true);
    setAnswers((previous) => ({ ...previous, [key]: value }));
    setServerIssues((list) => list.filter((i) => i.key !== key));
  };

  const goTo = (index: number) => {
    setStep(index);
    setError(null);
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const next = () => {
    const blocking = steps[current]?.fields.find((f) => allIssues.some((i) => i.key === f.key));
    setCheckedSteps((set) => new Set([...set, current]));
    if (blocking) {
      document.getElementById(`q-${blocking.key}`)?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    goTo(current + 1);
  };

  const showAllIssues = (list: FieldIssue[]) => {
    setCheckedSteps(new Set(steps.map((_, i) => i)));
    const first = list.map((i) => stepOf(i.key)).filter((i) => i >= 0);
    if (first.length) goTo(Math.min(...first));
    setError(t('apply.fixFirst'));
  };

  const onUpload = async (fieldKey: string, file: File) => {
    setError(null);
    try {
      // The first upload of a new application starts it first.
      if (!application) await persist();
      await upload.mutateAsync({ fieldKey, file });
      setServerIssues((list) => list.filter((i) => i.key !== fieldKey));
    } catch (e) {
      setError(storeErrorMessage(e, tStore));
      throw e;
    }
  };

  const onRemove = async (id: string) => {
    setError(null);
    try {
      await remove.mutateAsync(id);
    } catch (e) {
      setError(storeErrorMessage(e, tStore));
    }
  };

  const send = async (confirmDecline = false) => {
    setError(null);
    if (issues.length) {
      showAllIssues(issues);
      return;
    }
    try {
      await persist();
      await submit.mutateAsync({ confirmDecline });
      onSubmitted();
    } catch (e) {
      const refusal = refusalOf(e);
      if (refusal?.wouldDecline && refusal.reasons?.length) {
        setDeclineReasons(refusal.reasons);
        return;
      }
      if (refusal?.issues?.length) {
        setServerIssues(refusal.issues);
        showAllIssues(refusal.issues);
        return;
      }
      setError(storeErrorMessage(e, tStore));
    }
  };

  const busy = submit.isPending;

  return (
    <div ref={topRef} className="scroll-mt-28">
      {/* Nothing to show before the first save creates the application. */}
      {application || saveState !== 'idle' ? (
        <div className="mb-3 flex min-h-5 flex-wrap items-center justify-between gap-x-3 gap-y-1">
          {application ? (
            <p className="font-mono text-xs text-stone-500">
              {t('status.reference', { reference: application.reference })}
            </p>
          ) : (
            <span />
          )}
          <SaveIndicator state={saveState} />
        </div>
      ) : null}

      <RegistrationSteps
        labels={[
          phoneStep,
          ...steps.map((s) => inLocale(s.section.title, locale)),
          t('apply.review'),
        ]}
        current={current + 1}
        onPick={(index) => (index >= 1 && index - 1 <= current ? goTo(index - 1) : undefined)}
      />

      {application?.status === 'INFO_REQUESTED' ? (
        <div className="mt-5 flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <MessageSquareText className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div className="space-y-1.5">
            <p className="font-semibold">{t('apply.requestedTitle')}</p>
            {application.message ? (
              <p className="whitespace-pre-line">{application.message}</p>
            ) : null}
            {requested.size ? (
              <p className="text-amber-900">
                {t('status.toUpdate')}:{' '}
                {form.fields
                  .filter((f) => requested.has(f.key))
                  .map((f) => inLocale(f.label, locale))
                  .join(' · ')}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="store-rise mt-6 border-t border-stone-100 pt-6" key={current}>
        {current < reviewIndex ? (
          <>
            {/* Phones already show "Step n of m" above the progress bar. */}
            <p className="hidden text-xs font-semibold uppercase tracking-wide text-shop-deep sm:block">
              {t('apply.step', { current: current + 2, total: steps.length + 2 })}
            </p>
            <h2 className="mt-1 text-xl font-bold text-stone-900">
              {inLocale(steps[current]!.section.title, locale)}
            </h2>
            {inLocale(steps[current]!.section.description, locale) ? (
              <p className="mt-1 text-sm text-stone-600">
                {inLocale(steps[current]!.section.description, locale)}
              </p>
            ) : null}
            <div className="mt-6 space-y-7">
              {steps[current]!.fields.map((field) => (
                <Question
                  key={field.key}
                  field={field}
                  value={merged[field.key]}
                  onChange={(value) => change(field.key, value)}
                  options={form.choices[field.key] ?? []}
                  required={state.required.has(field.key)}
                  issue={issueOf(field.key)}
                  flagged={requested.has(field.key)}
                  files={files.filter((f) => f.fieldKey === field.key)}
                  onUpload={(file) => onUpload(field.key, file)}
                  onRemove={onRemove}
                  terms={field.showTerms ? form.terms : null}
                />
              ))}
            </div>
          </>
        ) : (
          <Review
            form={form}
            steps={steps}
            answers={merged}
            files={files}
            issues={allIssues}
            onEdit={goTo}
          />
        )}
      </div>

      {error ? (
        <p role="alert" className="mt-4 flex items-start gap-2 text-sm font-medium text-red-600">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </p>
      ) : null}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-5">
        <button
          type="button"
          className={cn(buttonClass.ghost, current === 0 && 'invisible')}
          onClick={() => goTo(current - 1)}
        >
          <ArrowLeft className="h-4 w-4" />
          {t('apply.back')}
        </button>
        {current < reviewIndex ? (
          <button type="button" className={buttonClass.primary} onClick={next}>
            {current === reviewIndex - 1 ? t('apply.review') : t('apply.next')}
            <ArrowRight className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            className={buttonClass.primary}
            onClick={() => void send()}
            disabled={busy}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {t('apply.submit')}
          </button>
        )}
      </div>

      {declineReasons ? (
        <WouldDecline
          reasons={declineReasons}
          busy={busy}
          onCheck={() => {
            setDeclineReasons(null);
            goTo(0);
          }}
          onSubmit={() => {
            setDeclineReasons(null);
            void send(true);
          }}
        />
      ) : null}
    </div>
  );
}

function SaveIndicator({ state }: Readonly<{ state: SaveState }>) {
  const t = useTranslations('merchantOnboarding.apply');
  if (state === 'idle') return null;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium',
        state === 'error' ? 'text-amber-700' : 'text-stone-500',
      )}
      aria-live="polite"
    >
      {state === 'saving' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
      {state === 'saved' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : null}
      {state === 'error' ? <CloudOff className="h-3.5 w-3.5" /> : null}
      {state === 'saving' ? t('saving') : state === 'saved' ? t('saved') : t('saveFailed')}
    </span>
  );
}

/**
 * Where the applicant is in the registration: the phone step, the form's
 * sections and the review. Phones get the step's name and a bar; larger
 * screens every step, numbered and joined. Steps already passed can be
 * picked to go back to them.
 */
export function RegistrationSteps({
  labels,
  current,
  onPick,
  className,
}: Readonly<{
  labels: string[];
  current: number;
  onPick?: (index: number) => void;
  className?: string;
}>) {
  const t = useTranslations('merchantOnboarding.apply');
  const percent = Math.round(((current + 1) / labels.length) * 100);
  return (
    <nav aria-label={t('stepsLabel')} className={className}>
      <div className="sm:hidden">
        <div className="flex items-baseline justify-between gap-3 text-xs font-semibold">
          <span className="uppercase tracking-wide text-shop-deep">
            {t('step', { current: current + 1, total: labels.length })}
          </span>
          <span className="truncate text-stone-600">{labels[current]}</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-100">
          <div
            className="h-full rounded-full bg-shop transition-all duration-500"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
      <ol className="hidden items-start sm:flex">
        {labels.map((label, index) => {
          const done = index < current;
          const active = index === current;
          const pickable = !!onPick && index < current;
          return (
            <li key={label + index} className="flex min-w-0 flex-1 items-start last:flex-none">
              <button
                type="button"
                onClick={() => onPick?.(index)}
                disabled={!pickable}
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'group flex w-24 shrink-0 flex-col items-center gap-1.5 text-center',
                  pickable && 'cursor-pointer',
                )}
              >
                <span
                  className={cn(
                    'flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold ring-4 transition',
                    active && 'bg-stone-900 text-white ring-shop/40',
                    done && 'bg-shop text-stone-900 ring-transparent group-hover:bg-shop-dark',
                    !active && !done && 'bg-stone-100 text-stone-400 ring-transparent',
                  )}
                >
                  {done ? <Check className="h-4 w-4" strokeWidth={3} /> : index + 1}
                </span>
                <span
                  className={cn(
                    'line-clamp-2 text-[11px] font-semibold leading-tight',
                    active ? 'text-stone-900' : done ? 'text-stone-700' : 'text-stone-400',
                  )}
                >
                  {label}
                </span>
              </button>
              {index < labels.length - 1 ? (
                <span
                  className={cn(
                    'mt-[1.05rem] h-0.5 min-w-3 flex-1 rounded-full',
                    done ? 'bg-shop' : 'bg-stone-200',
                  )}
                  aria-hidden
                />
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Review({
  form,
  steps,
  answers,
  files,
  issues,
  onEdit,
}: Readonly<{
  form: PublicForm;
  steps: Array<{ section: PublicForm['sections'][number]; fields: FieldDef[] }>;
  answers: Answers;
  files: ApplicantApplication['files'];
  issues: FieldIssue[];
  onEdit: (step: number) => void;
}>) {
  const t = useTranslations('merchantOnboarding');
  const locale = useLocale();
  return (
    <div>
      <h2 className="text-xl font-bold text-stone-900">{t('apply.reviewTitle')}</h2>
      <p className="mt-1 text-sm text-stone-600">{t('apply.reviewText')}</p>
      <div className="mt-6 space-y-6">
        {steps.map(({ section, fields }, index) => (
          <section key={section.id} className="rounded-2xl border border-stone-200">
            <header className="flex items-center justify-between gap-3 border-b border-stone-100 px-4 py-3">
              <h3 className="text-sm font-bold text-stone-900">
                {inLocale(section.title, locale)}
              </h3>
              <button
                type="button"
                onClick={() => onEdit(index)}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-semibold text-secondary hover:bg-stone-100"
              >
                <Pencil className="h-3.5 w-3.5" />
                {t('apply.edit')}
              </button>
            </header>
            <dl className="divide-y divide-stone-100">
              {fields.map((field) => {
                const problem = issues.some((i) => i.key === field.key);
                return (
                  <div
                    key={field.key}
                    className="grid gap-1 px-4 py-3 sm:grid-cols-[2fr_3fr] sm:gap-4"
                  >
                    <dt className="text-sm text-stone-500">{inLocale(field.label, locale)}</dt>
                    <dd
                      className={cn(
                        'text-sm font-medium break-words',
                        problem ? 'text-red-600' : 'text-stone-900',
                      )}
                    >
                      {problem ? (
                        <CircleAlert className="mr-1 inline h-4 w-4 align-[-3px]" />
                      ) : null}
                      {shownAnswer(
                        field,
                        answers[field.key],
                        form.choices[field.key] ?? [],
                        files,
                        t,
                        locale,
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ))}
      </div>
    </div>
  );
}

/** An answer as the applicant reads it back. */
function shownAnswer(
  field: FieldDef,
  value: AnswerValue | undefined,
  options: ResolvedOption[],
  files: ApplicantApplication['files'],
  t: (key: string, values?: Record<string, string | number>) => string,
  locale: string,
): ReactNode {
  if (field.type === 'checkbox')
    return value === true ? t('apply.accepted') : t('apply.notAnswered');
  if (value === undefined || value === null || isMissing(value))
    return <span className="font-normal text-stone-400">{t('apply.notAnswered')}</span>;
  const label = (v: string) => inLocale(options.find((o) => o.value === v)?.label, locale) || v;
  switch (field.type) {
    case 'file': {
      const names = files.filter((f) => f.fieldKey === field.key).map((f) => f.fileName);
      return names.length ? names.join(', ') : t('apply.files', { count: 0 });
    }
    case 'yesno':
      return value ? t('apply.yes') : t('apply.no');
    case 'select':
      return label(String(value));
    case 'multiselect':
      return (value as string[]).map(label).join(', ');
    case 'money':
    case 'number': {
      const n = Number(String(value).replace(/[\s,]/g, ''));
      const shown = Number.isFinite(n) ? n.toLocaleString('en-US') : String(value);
      return field.type === 'money' ? `${shown} ${t('apply.currency')}` : shown;
    }
    default:
      return String(value);
  }
}

function WouldDecline({
  reasons,
  busy,
  onCheck,
  onSubmit,
}: Readonly<{ reasons: Localized[]; busy: boolean; onCheck: () => void; onSubmit: () => void }>) {
  const t = useTranslations('merchantOnboarding.apply');
  const locale = useLocale();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="would-decline-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/40 p-4 sm:items-center"
    >
      <div className={cn(cardClass, 'store-rise w-full max-w-lg p-6')}>
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div>
            <h2 id="would-decline-title" className="text-lg font-bold text-stone-900">
              {t('wouldDeclineTitle')}
            </h2>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-stone-800">
              {reasons.map((reason, i) => (
                <li key={i}>{inLocale(reason, locale)}</li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-stone-600">{t('wouldDeclineText')}</p>
          </div>
        </div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className={buttonClass.danger} onClick={onSubmit} disabled={busy}>
            {t('submitAnyway')}
          </button>
          <button type="button" className={buttonClass.primary} onClick={onCheck} autoFocus>
            {t('checkAnswers')}
          </button>
        </div>
      </div>
    </div>
  );
}
