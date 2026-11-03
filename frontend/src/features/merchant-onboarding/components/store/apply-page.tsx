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
  RefreshCw,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SignInGate } from '@/features/storefront/components/sign-in-gate';
import { buttonClass, cardClass, EmptyState } from '@/features/storefront/components/ui';
import { useShopper } from '@/features/storefront/hooks/use-storefront';
import { storeErrorMessage } from '@/features/storefront/lib/store-errors';
import { cn } from '@/shared/lib/cn';
import {
  useApplicationForm,
  useMyApplication,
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

/** /store/sell/apply: the application form, one section per step, then a review. */
export function ApplyPage() {
  const t = useTranslations('merchantOnboarding');
  const tStore = useTranslations('storefront');
  const shopper = useShopper();
  const signedIn = !!shopper.data?.phone;
  const form = useApplicationForm();
  const mine = useMyApplication(signedIn);

  if (shopper.isLoading || form.isLoading || (signedIn && mine.isLoading)) return <ApplySkeleton />;
  if (!signedIn)
    return <SignInGate title={t('apply.signInTitle')} text={t('landing.verifyText')} />;
  if (!form.data || !mine.data)
    return (
      <EmptyState
        icon={<RefreshCw className="h-8 w-8" />}
        title={t('landing.loadFailed')}
        action={
          <button
            type="button"
            className={buttonClass.dark}
            onClick={() => {
              void form.refetch();
              void mine.refetch();
            }}
          >
            {tStore('errors.retry')}
          </button>
        }
      />
    );

  const application = mine.data.application;
  const editable =
    application && (application.status === 'DRAFT' || application.status === 'INFO_REQUESTED');
  if (!editable && !(mine.data.canApply && form.data.open))
    return (
      <EmptyState
        icon={<CircleAlert className="h-8 w-8" />}
        title={t('apply.notEditable')}
        action={
          <Link href="/store/sell" className={buttonClass.primary}>
            {t('apply.seeApplication')}
          </Link>
        }
      />
    );

  // A new application after a declined or withdrawn one starts from its answers.
  return (
    <Wizard
      form={form.data}
      application={editable ? application : null}
      initial={withoutFiles(application?.answers ?? {}, form.data.fields)}
    />
  );
}

function Wizard({
  form,
  application,
  initial,
}: Readonly<{ form: PublicForm; application: ApplicantApplication | null; initial: Answers }>) {
  const t = useTranslations('merchantOnboarding');
  const tStore = useTranslations('storefront');
  const locale = useLocale();
  const router = useRouter();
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
      router.push('/store/sell');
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
    <div ref={topRef} className="mx-auto max-w-3xl scroll-mt-24 px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/store/sell"
          className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-sm font-medium text-stone-600 hover:bg-stone-100 hover:text-stone-900"
        >
          <ArrowLeft className="h-4 w-4" />
          {t('nav.back')}
        </Link>
        <SaveIndicator state={saveState} />
      </div>

      <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
        {t('meta.applyTitle')}
      </h1>
      {application ? (
        <p className="mt-1 text-sm text-stone-500">
          {t('status.reference', { reference: application.reference })}
        </p>
      ) : null}

      {application?.status === 'INFO_REQUESTED' ? (
        <div className="mt-5 flex gap-3 rounded-3xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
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

      <Progress
        steps={steps.map((s) => inLocale(s.section.title, locale))}
        current={current}
        reviewLabel={t('apply.review')}
        onPick={(index) => (index <= current ? goTo(index) : undefined)}
      />

      <div className={cn(cardClass, 'store-rise mt-4 p-5 sm:p-7')} key={current}>
        {current < reviewIndex ? (
          <>
            <p className="text-xs font-semibold uppercase tracking-wide text-shop-deep">
              {t('apply.step', { current: current + 1, total: steps.length + 1 })}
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

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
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

function Progress({
  steps,
  current,
  reviewLabel,
  onPick,
}: Readonly<{
  steps: string[];
  current: number;
  reviewLabel: string;
  onPick: (index: number) => void;
}>) {
  const labels = [...steps, reviewLabel];
  return (
    <ol className="no-scrollbar mt-6 flex gap-2 overflow-x-auto pb-1">
      {labels.map((label, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={label + index} className="shrink-0">
            <button
              type="button"
              onClick={() => onPick(index)}
              disabled={index > current}
              aria-current={active ? 'step' : undefined}
              className={cn(
                'flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold transition',
                active && 'bg-stone-900 text-white',
                done && 'bg-shop-soft text-stone-900 hover:bg-shop-pale',
                !active && !done && 'bg-stone-100 text-stone-400',
              )}
            >
              <span
                className={cn(
                  'flex h-5 w-5 items-center justify-center rounded-full text-[11px]',
                  active ? 'bg-white/20' : done ? 'bg-shop text-stone-900' : 'bg-stone-200',
                )}
              >
                {done ? <Check className="h-3 w-3" /> : index + 1}
              </span>
              {label}
            </button>
          </li>
        );
      })}
    </ol>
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

function ApplySkeleton() {
  return (
    <div className="mx-auto max-w-3xl animate-pulse px-4 pt-10 sm:px-6" aria-hidden>
      <div className="h-8 w-64 rounded-full bg-stone-200" />
      <div className="mt-6 flex gap-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-7 w-24 rounded-full bg-stone-200" />
        ))}
      </div>
      <div className="mt-4 h-96 rounded-3xl bg-stone-200/70" />
    </div>
  );
}
