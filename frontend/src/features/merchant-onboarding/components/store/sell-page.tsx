'use client';

import {
  ArrowRight,
  BadgePercent,
  Banknote,
  Boxes,
  Check,
  CircleCheck,
  ClipboardList,
  CircleSlash,
  ClipboardPen,
  Clock,
  FileText,
  ImageIcon,
  KeyRound,
  LayoutDashboard,
  Loader2,
  MessageSquareText,
  Package,
  PartyPopper,
  RefreshCw,
  ShieldCheck,
  Store,
  Undo2,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { PhoneVerification } from '@/features/storefront/components/phone-verification';
import { buttonClass, cardClass, EmptyState } from '@/features/storefront/components/ui';
import { useShopper } from '@/features/storefront/hooks/use-storefront';
import { storeErrorMessage } from '@/features/storefront/lib/store-errors';
import { cn } from '@/shared/lib/cn';
import {
  useApplicationForm,
  useMyApplication,
  useTestSignIn,
  useWithdrawApplication,
} from '../../hooks/use-application';
import { withoutFiles } from '../../lib/form-helpers';
import { inLocale } from '../../lib/policy';
import type { ApplicantState, ApplicationStatus, PublicForm } from '../../types';
import { ApplicationWizard, RegistrationSteps } from './apply-page';
import { TermsDialog } from './question';

/**
 * /store/sell: registering as a merchant, start to finish on one page. A short
 * header says what selling on Gebeya means; the registration card is the page:
 * the phone check, then the application form step by step, then the
 * application's status. What to have ready and how it works sit beside it.
 */
export function SellPage() {
  const t = useTranslations('merchantOnboarding');
  const tStore = useTranslations('storefront');
  const shopper = useShopper();
  const signedIn = !!shopper.data?.phone;
  const form = useApplicationForm();
  const mine = useMyApplication(signedIn);

  if (form.isLoading) return <SellSkeleton />;
  if (!form.data)
    return (
      <EmptyState
        icon={<RefreshCw className="h-8 w-8" />}
        title={t('landing.loadFailed')}
        action={
          <button type="button" className={buttonClass.dark} onClick={() => void form.refetch()}>
            {tStore('errors.retry')}
          </button>
        }
      />
    );

  const policy = form.data;
  // Past applying (submitted or approved), what to have ready has served its
  // purpose, and How it works shows where the applicant is.
  const status = signedIn ? mine.data?.application?.status : undefined;
  const stage = status === 'APPROVED' ? 2 : status && WAITING.has(status) ? 1 : undefined;
  return (
    <div className="pb-16">
      <Header form={policy} />
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        {/* items-start: each column as tall as its content, not stretched to the other's. */}
        <div className="relative z-10 -mt-16 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-8">
          <section
            id="apply"
            aria-label={t('landing.registerTitle')}
            className={cn(
              cardClass,
              'store-rise min-w-0 scroll-mt-24 p-5 shadow-xl shadow-stone-900/[0.06] sm:p-8',
            )}
          >
            <Registration
              form={policy}
              signedIn={signedIn}
              checking={shopper.isLoading || (signedIn && mine.isLoading)}
              state={mine.data}
              onRetry={() => void mine.refetch()}
            />
          </section>
          <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            {stage === undefined ? <BeforeYouStart form={policy} /> : null}
            <HowItWorks current={stage} />
            <WhySell />
          </aside>
        </div>
      </div>
    </div>
  );
}

/** What selling on Gebeya is, in a few lines: the policy's own title and text. */
function Header({ form }: Readonly<{ form: PublicForm }>) {
  const t = useTranslations('merchantOnboarding.landing');
  const locale = useLocale();
  const body = inLocale(form.intro.body, locale);
  return (
    <section className="relative overflow-hidden bg-gradient-to-br from-shop-soft via-[#fff8e7] to-[#fbfaf7]">
      <div
        className="store-honeycomb pointer-events-none absolute inset-0 opacity-60 [mask-image:linear-gradient(100deg,transparent_30%,black_80%)]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-shop/30 blur-3xl"
        aria-hidden
      />
      <div className="store-rise relative mx-auto max-w-7xl px-4 pb-24 pt-8 sm:px-6 sm:pt-10">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-shop-deeper shadow-sm ring-1 ring-shop/40">
          <Store className="h-4 w-4" />
          {t('eyebrow')}
        </span>
        <h1 className="mt-4 text-3xl font-extrabold leading-tight tracking-tight text-stone-900 sm:text-4xl lg:text-5xl">
          {inLocale(form.intro.title, locale)}
        </h1>
        {body ? (
          <p className="mt-3 line-clamp-4 max-w-2xl whitespace-pre-line text-base leading-relaxed text-stone-700 sm:text-lg">
            {body}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/**
 * The registration card's content: the phone check before anything else, then
 * the form (a new application, a draft, or one sent back for changes), then the
 * application's status once it is submitted.
 */
function Registration({
  form,
  signedIn,
  checking,
  state,
  onRetry,
}: Readonly<{
  form: PublicForm;
  signedIn: boolean;
  checking: boolean;
  state: ApplicantState | undefined;
  onRetry: () => void;
}>) {
  const t = useTranslations('merchantOnboarding');
  const tStore = useTranslations('storefront');
  // A new application after a declined or withdrawn one, once asked for.
  const [starting, setStarting] = useState(false);

  if (checking) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-stone-400" />
      </div>
    );
  }
  if (!signedIn) return <PhoneStep form={form} />;
  if (!state) {
    return (
      <div className="py-16 text-center">
        <p className="font-semibold text-stone-900">{t('landing.loadFailed')}</p>
        <button type="button" onClick={onRetry} className={cn(buttonClass.dark, 'mt-4')}>
          {tStore('errors.retry')}
        </button>
      </div>
    );
  }

  const app = state.application;
  const editable = !!app && (app.status === 'DRAFT' || app.status === 'INFO_REQUESTED');
  const canStart = state.canApply && form.open;
  if (editable || (canStart && (!app || starting))) {
    return (
      <>
        <CardTitle
          title={app?.status === 'INFO_REQUESTED' ? t('status.update') : t('landing.registerTitle')}
          text={t('landing.registerText')}
        />
        <div className="mt-6">
          <ApplicationWizard
            form={form}
            application={editable ? app : null}
            // A new application after a declined or withdrawn one starts from its answers.
            initial={withoutFiles(app?.answers ?? {}, form.fields)}
            phoneStep={t('landing.phoneStep')}
            onSubmitted={() => {
              setStarting(false);
              document.getElementById('apply')?.scrollIntoView({ behavior: 'smooth' });
            }}
          />
        </div>
        {editable ? <Withdraw className="mt-4" /> : null}
      </>
    );
  }
  return (
    <ApplicationPanel
      form={form}
      state={state}
      onStart={() => {
        setStarting(true);
        document.getElementById('apply')?.scrollIntoView({ behavior: 'smooth' });
      }}
    />
  );
}

function CardTitle({ title, text }: Readonly<{ title: string; text: string }>) {
  return (
    <div className="flex items-start gap-4">
      <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-shop-soft text-shop-deeper sm:flex">
        <ClipboardPen className="h-6 w-6" />
      </span>
      <div>
        <h2 className="text-xl font-extrabold tracking-tight text-stone-900 sm:text-2xl">
          {title}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-stone-600">{text}</p>
      </div>
    </div>
  );
}

/** Step one, before the form: verify the phone the application is saved to. */
function PhoneStep({ form }: Readonly<{ form: PublicForm }>) {
  const t = useTranslations('merchantOnboarding');
  const locale = useLocale();
  // The form's sections, as the steps still to come.
  const sections = form.sections.filter((s) => form.fields.some((f) => f.section === s.id));
  return (
    <>
      <CardTitle
        title={form.open ? t('landing.registerTitle') : t('landing.closedTitle')}
        text={
          form.open
            ? t('landing.registerText')
            : `${inLocale(form.closedMessage, locale)} ${t('landing.checkStatus')}`
        }
      />
      {form.open ? (
        <RegistrationSteps
          className="mt-6"
          labels={[
            t('landing.phoneStep'),
            ...sections.map((s) => inLocale(s.title, locale)),
            t('apply.review'),
          ]}
          current={0}
        />
      ) : null}
      <div className="mt-6 border-t border-stone-100 pt-6">
        <div className="max-w-lg">
          <h3 className="text-lg font-bold text-stone-900">{t('landing.verifyTitle')}</h3>
          <p className="mt-1 text-sm leading-relaxed text-stone-600">{t('landing.verifyText')}</p>
          <PhoneVerification className="mt-5" note={t('landing.smsNote')} />
          {form.open ? (
            <p className="mt-5 text-sm text-stone-500">{t('landing.checkStatus')}</p>
          ) : null}
        </div>
      </div>
    </>
  );
}

/** What the criteria check and the documents the form asks for (whichever there are). */
function BeforeYouStart({ form }: Readonly<{ form: PublicForm }>) {
  const t = useTranslations('merchantOnboarding.landing');
  const locale = useLocale();
  const { requirements } = form;
  const documents = form.fields.filter((f) => f.type === 'file');
  if (!requirements.length && !documents.length && !form.terms) return null;
  return (
    <section className={cn(cardClass, 'p-5')}>
      <h2 className="text-base font-bold text-stone-900">{t('beforeTitle')}</h2>
      <p className="mt-0.5 text-sm text-stone-500">{t('beforeText')}</p>
      {requirements.length ? (
        <div className="mt-4">
          <ListTitle
            icon={<ShieldCheck className="h-4 w-4" />}
            tone="bg-emerald-50 text-emerald-700"
          >
            {t('requirements')}
          </ListTitle>
          <ul className="mt-3 space-y-2">
            {requirements.map((r) => (
              <li key={r.id} className="flex gap-2.5 text-sm leading-relaxed text-stone-700">
                <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                {inLocale(r.message, locale)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {documents.length ? (
        <div className={cn(requirements.length && 'mt-5 border-t border-stone-100 pt-4')}>
          <ListTitle icon={<FileText className="h-4 w-4" />} tone="bg-shop-soft text-shop-deeper">
            {t('documents')}
          </ListTitle>
          <ul className="mt-3 space-y-1.5">
            {documents.map((field) => {
              const Icon = field.accept.includes('pdf') ? FileText : ImageIcon;
              // Optional, or asked only of some businesses (shown or required by an earlier answer).
              const note =
                !field.required && !field.requiredWhen
                  ? t('optional')
                  : field.visibleWhen || field.requiredWhen
                    ? t('ifApplies')
                    : null;
              return (
                <li
                  key={field.key}
                  className="flex items-center gap-2.5 rounded-xl bg-stone-50 px-3 py-2 text-sm font-medium text-stone-800"
                >
                  <Icon className="h-4 w-4 shrink-0 text-stone-400" />
                  <span className="min-w-0 flex-1">{inLocale(field.label, locale)}</span>
                  {note ? (
                    <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-stone-500 ring-1 ring-stone-200">
                      {note}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {form.terms ? <TermsLink terms={form.terms} /> : null}
    </section>
  );
}

/** The merchant terms, readable before applying. */
function TermsLink({ terms }: Readonly<{ terms: NonNullable<PublicForm['terms']> }>) {
  const t = useTranslations('merchantOnboarding.apply');
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-5 flex w-full items-center gap-2.5 border-t border-stone-100 pt-4 text-left text-sm font-semibold text-secondary hover:underline"
      >
        <FileText className="h-4 w-4 shrink-0" />
        {t('readTerms')}
      </button>
      <TermsDialog terms={terms} open={open} onOpenChange={setOpen} />
    </>
  );
}

function ListTitle({
  icon,
  tone,
  children,
}: Readonly<{ icon: ReactNode; tone: string; children: ReactNode }>) {
  return (
    <h3 className="flex items-center gap-2.5 text-sm font-bold text-stone-900">
      <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-xl', tone)}>
        {icon}
      </span>
      {children}
    </h3>
  );
}

/**
 * From applying to selling: three numbered steps, joined by a line. With
 * `current` (a submitted or approved application), the steps behind it are
 * ticked and the step the applicant is at stands out.
 */
function HowItWorks({ current }: Readonly<{ current?: number }>) {
  const t = useTranslations('merchantOnboarding.landing');
  const steps = [
    { title: t('step1Title'), text: t('step1Text') },
    { title: t('step2Title'), text: t('step2Text') },
    { title: t('step3Title'), text: t('step3Text') },
  ];
  const tracking = current !== undefined;
  return (
    <section className={cn(cardClass, 'p-5')}>
      <h2 className="text-base font-bold text-stone-900">{t('howTitle')}</h2>
      <ol className="mt-4 space-y-4">
        {steps.map((step, i) => {
          const done = tracking && i < current;
          const active = i === current;
          return (
            <li
              key={step.title}
              className="relative flex gap-3"
              aria-current={active ? 'step' : undefined}
            >
              {i < steps.length - 1 ? (
                <span
                  className={cn(
                    'absolute bottom-[-1rem] left-[0.95rem] top-9 w-0.5 rounded-full',
                    done ? 'bg-emerald-500/60' : 'bg-shop/50',
                  )}
                  aria-hidden
                />
              ) : null}
              <span
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                  done
                    ? 'bg-emerald-600 text-white'
                    : active
                      ? 'bg-stone-900 text-white ring-4 ring-shop/40'
                      : tracking
                        ? 'bg-stone-100 text-stone-400'
                        : 'bg-stone-900 text-white',
                )}
              >
                {done ? <Check className="h-4 w-4" strokeWidth={3} /> : i + 1}
              </span>
              <div>
                <p
                  className={cn(
                    'text-sm font-bold',
                    tracking && !active && !done ? 'text-stone-500' : 'text-stone-900',
                  )}
                >
                  {step.title}
                </p>
                <p className="mt-0.5 text-sm leading-relaxed text-stone-600">{step.text}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * The first things a merchant does in the portal. Once approved, the way to get
 * the shop going; while the application waits, what to get ready meanwhile.
 */
function FirstSteps({ approved }: Readonly<{ approved: boolean }>) {
  const t = useTranslations('merchantOnboarding');
  const steps = [
    { icon: Package, title: t('next.productsTitle'), text: t('next.productsText') },
    { icon: Boxes, title: t('next.stockTitle'), text: t('next.stockText') },
    { icon: ClipboardList, title: t('next.ordersTitle'), text: t('next.ordersText') },
    {
      icon: BadgePercent,
      title: t('next.discountsTitle'),
      text: t('next.discountsText'),
      optional: true,
    },
  ];
  return (
    <section className="mt-8 border-t border-stone-100 pt-6">
      <h3 className="text-lg font-bold text-stone-900">
        {approved ? t('next.title') : t('next.waitingTitle')}
      </h3>
      <p className="mt-1 text-sm leading-relaxed text-stone-600">
        {approved ? t('next.text') : t('next.waitingText')}
      </p>
      <ol className="mt-4 grid gap-3 sm:grid-cols-2">
        {steps.map(({ icon: Icon, title, text, optional }) => (
          <li key={title} className="flex gap-3 rounded-2xl bg-stone-50 p-4 ring-1 ring-stone-100">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-shop-soft text-shop-deeper">
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold text-stone-900">
                {title}
                {optional ? (
                  <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-stone-500 ring-1 ring-stone-200">
                    {t('landing.optional')}
                  </span>
                ) : null}
              </p>
              <p className="mt-0.5 text-sm leading-relaxed text-stone-600">{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Why sell on Gebeya, briefly. */
function WhySell() {
  const t = useTranslations('merchantOnboarding.landing');
  const benefits = [
    { icon: Users, title: t('benefitReach'), text: t('benefitReachText') },
    { icon: Banknote, title: t('benefitPaid'), text: t('benefitPaidText') },
    { icon: LayoutDashboard, title: t('benefitManage'), text: t('benefitManageText') },
  ];
  return (
    <section className={cn(cardClass, 'p-5')}>
      <h2 className="text-base font-bold text-stone-900">{t('whyTitle')}</h2>
      <ul className="mt-4 space-y-4">
        {benefits.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-shop-soft text-shop-deeper">
              <Icon className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-bold text-stone-900">{title}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-stone-600">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const STATUS_ICON: Record<ApplicationStatus, ReactNode> = {
  DRAFT: <FileText className="h-6 w-6" />,
  IN_REVIEW: <Clock className="h-6 w-6" />,
  INFO_REQUESTED: <MessageSquareText className="h-6 w-6" />,
  APPROVAL_PENDING: <Clock className="h-6 w-6" />,
  APPROVED: <PartyPopper className="h-6 w-6" />,
  DECLINED: <CircleSlash className="h-6 w-6" />,
  WITHDRAWN: <Undo2 className="h-6 w-6" />,
};

const STATUS_TONE: Record<ApplicationStatus, string> = {
  DRAFT: 'bg-shop-soft text-shop-deep',
  IN_REVIEW: 'bg-sky-100 text-sky-700',
  INFO_REQUESTED: 'bg-amber-100 text-amber-700',
  APPROVAL_PENDING: 'bg-sky-100 text-sky-700',
  APPROVED: 'bg-emerald-100 text-emerald-700',
  DECLINED: 'bg-red-100 text-red-700',
  WITHDRAWN: 'bg-stone-100 text-stone-600',
};

/** While a submitted application waits: submitted, under review (here), decision. */
const WAITING: ReadonlySet<ApplicationStatus> = new Set(['IN_REVIEW', 'APPROVAL_PENDING']);

/**
 * Development SMS bypass only: the sign-in details the approval SMS would have
 * carried. Each request sets a new temporary password.
 */
function TestSignIn() {
  const t = useTranslations('merchantOnboarding');
  const tStore = useTranslations('storefront');
  const signIn = useTestSignIn();
  const details = signIn.data;
  return (
    <div className="rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <p className="font-semibold">{t('status.testTitle')}</p>
      <p className="mt-1 text-amber-900">{t('status.testText')}</p>
      {details ? (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-amber-900">{t('status.testPhone')}</dt>
          <dd className="font-mono font-semibold select-all">{details.phoneNumber}</dd>
          <dt className="text-amber-900">{t('status.testPassword')}</dt>
          <dd className="font-mono font-semibold break-all select-all">{details.password}</dd>
        </dl>
      ) : null}
      {signIn.isError ? (
        <p role="alert" className="mt-2 font-medium text-red-600">
          {storeErrorMessage(signIn.error, tStore)}
        </p>
      ) : null}
      <button
        type="button"
        className={cn(buttonClass.outline, 'mt-3 h-10 w-full')}
        disabled={signIn.isPending}
        onClick={() => signIn.mutate()}
      >
        {signIn.isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <KeyRound className="h-4 w-4" />
        )}
        {details ? t('status.testAgain') : t('status.testShow')}
      </button>
    </div>
  );
}

/** A submitted application: where it stands and what can be done about it. */
function ApplicationPanel({
  form,
  state,
  onStart,
}: Readonly<{ form: PublicForm; state: ApplicantState; onStart: () => void }>) {
  const t = useTranslations('merchantOnboarding');
  const locale = useLocale();
  const format = useFormatter();
  const app = state.application;
  const day = (value: string) =>
    format.dateTime(new Date(`${value.slice(0, 10)}T12:00:00Z`), {
      dateStyle: 'long',
      timeZone: 'UTC',
    });
  const canStart = state.canApply && form.open;
  const startButton = (label: string) => (
    <button type="button" onClick={onStart} className={cn(buttonClass.primary, 'w-full sm:w-auto')}>
      {label}
      <ArrowRight className="h-4 w-4" />
    </button>
  );

  if (!app || app.status === 'WITHDRAWN') {
    return (
      <div>
        {app ? <StatusHeader status="WITHDRAWN" reference={app.reference} /> : null}
        {canStart ? (
          <>
            <h2 className={cn('text-xl font-bold text-stone-900', app && 'mt-6')}>
              {t('landing.readyTitle')}
            </h2>
            <p className="mb-5 mt-1.5 text-sm leading-relaxed text-stone-600">
              {t('landing.readyText')}
            </p>
            {startButton(app ? t('status.applyAgain') : t('landing.start'))}
          </>
        ) : (
          <>
            <h2 className={cn('text-xl font-bold text-stone-900', app && 'mt-6')}>
              {t('landing.closedTitle')}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
              {inLocale(form.closedMessage, locale)}
            </p>
          </>
        )}
      </div>
    );
  }

  const status = app.status;
  const testSignIn = status === 'APPROVED' && state.testSignIn;

  return (
    <div>
      <StatusHeader
        status={status}
        reference={app.reference}
        text={testSignIn ? t('status.testApprovedText') : undefined}
      />
      {app.submittedAt ? (
        <p className="mt-3 text-xs text-stone-500">
          {t('status.submitted', { date: day(app.submittedAt) })}
        </p>
      ) : null}

      {WAITING.has(status) ? (
        <RegistrationSteps
          className="mt-6"
          labels={[t('track.submitted'), t('track.review'), t('track.decision')]}
          current={1}
        />
      ) : null}

      {status === 'DECLINED' && app.declineReasons.length ? (
        <div className="mt-6 rounded-2xl bg-red-50 p-4">
          <p className="text-sm font-semibold text-red-900">{t('status.reasons')}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-red-900">
            {app.declineReasons.map((reason, i) => (
              <li key={i}>{inLocale(reason, locale)}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {app.message && status === 'DECLINED' ? (
        <div className="mt-5 rounded-2xl bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">{t('status.message')}</p>
          <p className="mt-1 whitespace-pre-line">{app.message}</p>
        </div>
      ) : null}

      <div className="mt-6 space-y-3">
        {status === 'APPROVED' ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            <Link href="/login" className={cn(buttonClass.primary, 'w-full shrink-0 sm:w-auto')}>
              {t('status.portal')}
              <ArrowRight className="h-4 w-4" />
            </Link>
            <p className="text-sm text-stone-600">{t('next.signInHint')}</p>
          </div>
        ) : null}
        {testSignIn ? <TestSignIn /> : null}
        {status === 'DECLINED' ? (
          state.reapplyFrom ? (
            <p className="text-sm text-stone-600">
              {t('status.reapplyFrom', { date: day(state.reapplyFrom) })}
            </p>
          ) : canStart ? (
            startButton(t('status.applyAgain'))
          ) : null
        ) : null}

        {status === 'IN_REVIEW' ? <Withdraw /> : null}
      </div>

      {status === 'APPROVED' || WAITING.has(status) ? (
        <FirstSteps approved={status === 'APPROVED'} />
      ) : null}
    </div>
  );
}

/** Withdrawing an application not decided yet: asked once more first. */
function Withdraw({ className }: Readonly<{ className?: string }>) {
  const t = useTranslations('merchantOnboarding');
  const tStore = useTranslations('storefront');
  const withdraw = useWithdrawApplication();
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button
        type="button"
        className={cn(buttonClass.ghost, 'text-stone-600', className)}
        onClick={() => setConfirming(true)}
      >
        {t('status.withdraw')}
      </button>
    );
  }
  return (
    <div className={cn('rounded-2xl border border-stone-200 p-4', className)}>
      <p className="text-sm font-semibold text-stone-900">{t('status.withdrawTitle')}</p>
      <p className="mt-1 text-sm text-stone-600">{t('status.withdrawText')}</p>
      {withdraw.isError ? (
        <p role="alert" className="mt-2 text-sm font-medium text-red-600">
          {storeErrorMessage(withdraw.error, tStore)}
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className={cn(buttonClass.danger, 'h-10 flex-1 border border-red-200')}
          disabled={withdraw.isPending}
          onClick={() => withdraw.mutate(undefined, { onSuccess: () => setConfirming(false) })}
        >
          {withdraw.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {t('status.withdrawConfirm')}
        </button>
        <button
          type="button"
          className={cn(buttonClass.outline, 'h-10 flex-1')}
          onClick={() => setConfirming(false)}
        >
          {t('status.keep')}
        </button>
      </div>
    </div>
  );
}

function StatusHeader({
  status,
  reference,
  text,
}: Readonly<{ status: ApplicationStatus; reference: string; text?: string }>) {
  const t = useTranslations('merchantOnboarding.status');
  return (
    <div className="flex items-start gap-4">
      <span
        className={cn(
          'store-pop flex h-14 w-14 shrink-0 items-center justify-center rounded-full',
          STATUS_TONE[status],
        )}
      >
        {STATUS_ICON[status]}
      </span>
      <div>
        <h2 className="text-xl font-extrabold leading-snug tracking-tight text-stone-900 sm:text-2xl">
          {t(`${status}.title`)}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-stone-600">{text ?? t(`${status}.text`)}</p>
        <p className="mt-1.5 font-mono text-xs text-stone-500">{t('reference', { reference })}</p>
      </div>
    </div>
  );
}

function SellSkeleton() {
  return (
    <div aria-hidden>
      <div className="bg-gradient-to-br from-shop-soft via-[#fff8e7] to-[#fbfaf7]">
        <div className="mx-auto max-w-7xl animate-pulse space-y-4 px-4 pb-24 pt-10 sm:px-6">
          <div className="h-7 w-40 rounded-full bg-white/80" />
          <div className="h-12 w-2/3 max-w-xl rounded-2xl bg-stone-200/70" />
          <div className="h-12 w-full max-w-2xl rounded-2xl bg-stone-200/60" />
        </div>
      </div>
      <div className="mx-auto -mt-16 grid max-w-7xl animate-pulse gap-6 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-8">
        <div className="h-[28rem] rounded-3xl bg-white shadow-xl shadow-stone-900/[0.06]" />
        <div className="space-y-4">
          <div className="h-48 rounded-3xl bg-stone-200/60" />
          <div className="h-56 rounded-3xl bg-stone-200/60" />
        </div>
      </div>
    </div>
  );
}
