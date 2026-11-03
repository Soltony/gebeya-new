'use client';

import {
  ArrowRight,
  Banknote,
  CircleCheck,
  CircleSlash,
  ClipboardPen,
  Clock,
  FileText,
  ImageIcon,
  KeyRound,
  LayoutDashboard,
  Loader2,
  MessageSquareText,
  PartyPopper,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Store,
  Undo2,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { PhoneVerification } from '@/features/storefront/components/phone-verification';
import {
  buttonClass,
  cardClass,
  EmptyState,
  SectionTitle,
} from '@/features/storefront/components/ui';
import { useShopper } from '@/features/storefront/hooks/use-storefront';
import { storeErrorMessage } from '@/features/storefront/lib/store-errors';
import { cn } from '@/shared/lib/cn';
import {
  useApplicationForm,
  useMyApplication,
  useTestSignIn,
  useWithdrawApplication,
} from '../../hooks/use-application';
import { inLocale } from '../../lib/policy';
import type { ApplicantState, ApplicationStatus, PublicForm } from '../../types';

/** /store/sell: why sell on Gebeya, what it takes, and the applicant's application. */
export function SellPage() {
  const t = useTranslations('merchantOnboarding');
  const tStore = useTranslations('storefront');
  const locale = useLocale();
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
  const body = inLocale(policy.intro.body, locale);
  // The closing call to action, while the visitor can still start an application.
  const startable = policy.open && (signedIn ? !!mine.data?.canApply : !shopper.isLoading);

  return (
    <div className="pb-14">
      {/* The home page's hero: warm gradient, honeycomb fading in on the right. */}
      <section className="relative overflow-hidden bg-gradient-to-br from-shop-soft via-[#fff8e7] to-[#fbfaf7]">
        <div
          className="store-honeycomb pointer-events-none absolute inset-0 opacity-60 [mask-image:linear-gradient(100deg,transparent_30%,black_80%)]"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-shop/30 blur-3xl"
          aria-hidden
        />
        <div className="relative mx-auto grid max-w-7xl gap-8 px-4 pb-20 pt-10 sm:px-6 sm:pt-14 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-14 lg:pb-28 lg:pt-16">
          <div className="store-rise">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-shop-deeper shadow-sm ring-1 ring-shop/40">
              <Store className="h-4 w-4" />
              {t('landing.eyebrow')}
            </span>
            <h1 className="mt-5 text-4xl font-extrabold leading-[1.05] tracking-tight text-stone-900 sm:text-5xl lg:text-6xl">
              {inLocale(policy.intro.title, locale)}
            </h1>
            {body ? (
              <p className="mt-5 max-w-xl whitespace-pre-line text-base leading-relaxed text-stone-700 sm:text-lg">
                {body}
              </p>
            ) : null}
          </div>

          <div
            id="apply"
            className="store-rise scroll-mt-24 rounded-3xl bg-white p-6 shadow-xl shadow-stone-900/[0.06] ring-1 ring-stone-900/5 sm:p-8"
            style={{ animationDelay: '80ms' }}
          >
            {shopper.isLoading || (signedIn && mine.isLoading) ? (
              <div className="flex justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-stone-400" />
              </div>
            ) : signedIn && mine.data ? (
              <ApplicationPanel form={policy} state={mine.data} />
            ) : (
              <>
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-shop-soft text-shop-deeper">
                  <Smartphone className="h-6 w-6" />
                </span>
                <h2 className="mt-4 text-xl font-bold text-stone-900 sm:text-2xl">
                  {policy.open ? t('landing.verifyTitle') : t('landing.closedTitle')}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
                  {policy.open
                    ? t('landing.verifyText')
                    : `${inLocale(policy.closedMessage, locale)} ${t('landing.checkStatus')}`}
                </p>
                <PhoneVerification className="mt-6" note={t('landing.smsNote')} />
              </>
            )}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <Benefits />
        <Steps />
        <BeforeYouStart form={policy} />
        {startable ? <ClosingCall href={signedIn ? '/store/sell/apply' : '#apply'} /> : null}
      </div>
    </div>
  );
}

/** Why sell on Gebeya: three cards across the foot of the hero. */
function Benefits() {
  const t = useTranslations('merchantOnboarding.landing');
  const benefits = [
    { icon: Users, title: t('benefitReach'), text: t('benefitReachText') },
    { icon: Banknote, title: t('benefitPaid'), text: t('benefitPaidText') },
    { icon: LayoutDashboard, title: t('benefitManage'), text: t('benefitManageText') },
  ];
  return (
    <ul className="relative z-10 -mt-12 grid gap-3 sm:grid-cols-3 sm:gap-4">
      {benefits.map(({ icon: Icon, title, text }, i) => (
        <li
          key={title}
          className="store-rise flex gap-4 rounded-3xl bg-white p-5 shadow-[0_8px_30px_rgba(28,25,23,0.06)] ring-1 ring-stone-200/70 sm:flex-col sm:gap-3 sm:p-6"
          style={{ animationDelay: `${160 + i * 70}ms` }}
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-shop-soft text-shop-deeper">
            <Icon className="h-5 w-5" />
          </span>
          <div>
            <p className="font-bold text-stone-900">{title}</p>
            <p className="mt-1 text-sm leading-relaxed text-stone-600">{text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** From applying to selling: three numbered steps, joined by a line. */
function Steps() {
  const t = useTranslations('merchantOnboarding.landing');
  const steps = [
    { title: t('step1Title'), text: t('step1Text') },
    { title: t('step2Title'), text: t('step2Text') },
    { title: t('step3Title'), text: t('step3Text') },
  ];
  return (
    <section className="mt-16 lg:mt-20">
      <SectionTitle title={t('howTitle')} subtitle={t('howText')} />
      <ol className="mt-6 grid gap-5 sm:grid-cols-3 sm:gap-6">
        {steps.map((step, i) => (
          <li key={step.title} className="relative flex gap-4 sm:block">
            {i < steps.length - 1 ? (
              <span
                className="absolute bottom-[-1.25rem] left-[1.2rem] top-12 w-0.5 rounded-full bg-shop/50 sm:bottom-auto sm:left-[3.25rem] sm:right-[-0.75rem] sm:top-[1.2rem] sm:h-0.5 sm:w-auto"
                aria-hidden
              />
            ) : null}
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-stone-900 text-sm font-bold text-white shadow-sm">
              {i + 1}
            </span>
            <div className="sm:mt-4">
              <p className="font-bold text-stone-900">{step.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-stone-600">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** What the criteria check and the documents the form asks for (whichever there are). */
function BeforeYouStart({ form }: Readonly<{ form: PublicForm }>) {
  const t = useTranslations('merchantOnboarding.landing');
  const locale = useLocale();
  const { requirements } = form;
  const documents = form.fields.filter((f) => f.type === 'file');
  if (!requirements.length && !documents.length) return null;
  const both = requirements.length > 0 && documents.length > 0;
  return (
    <section className="mt-16 lg:mt-20">
      <SectionTitle title={t('beforeTitle')} subtitle={t('beforeText')} />
      <div className={cn(cardClass, 'mt-6 grid', both && 'md:grid-cols-2')}>
        {requirements.length ? (
          <div className="p-6 sm:p-8">
            <ListTitle
              icon={<ShieldCheck className="h-5 w-5" />}
              tone="bg-emerald-50 text-emerald-700"
            >
              {t('requirements')}
            </ListTitle>
            <ul className="mt-5 space-y-3">
              {requirements.map((r) => (
                <li key={r.id} className="flex gap-3 text-sm leading-relaxed text-stone-700">
                  <CircleCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                  {inLocale(r.message, locale)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {documents.length ? (
          <div
            className={cn(
              'p-6 sm:p-8',
              both && 'border-t border-stone-100 md:border-l md:border-t-0',
            )}
          >
            <ListTitle icon={<FileText className="h-5 w-5" />} tone="bg-shop-soft text-shop-deeper">
              {t('documents')}
            </ListTitle>
            <ul className="mt-5 space-y-2">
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
                    className="flex items-center gap-3 rounded-2xl bg-stone-50 px-4 py-3 text-sm font-medium text-stone-800"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-stone-400" />
                    <span className="min-w-0 flex-1">{inLocale(field.label, locale)}</span>
                    {note ? (
                      <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-stone-500 ring-1 ring-stone-200">
                        {note}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function ListTitle({
  icon,
  tone,
  children,
}: Readonly<{ icon: ReactNode; tone: string; children: ReactNode }>) {
  return (
    <h3 className="flex items-center gap-3 text-base font-bold text-stone-900">
      <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl', tone)}>
        {icon}
      </span>
      {children}
    </h3>
  );
}

/** The last word: start an application (from the phone check when signed out). */
function ClosingCall({ href }: Readonly<{ href: string }>) {
  const t = useTranslations('merchantOnboarding.landing');
  return (
    <section className="relative mt-16 overflow-hidden rounded-[2rem] bg-stone-900 px-6 py-10 text-white sm:px-10 sm:py-12 lg:mt-20">
      <div
        className="pointer-events-none absolute -bottom-28 -right-16 h-80 w-80 rounded-full bg-shop/25 blur-3xl"
        aria-hidden
      />
      <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t('ctaTitle')}</h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-stone-300 sm:text-base">
            {t('ctaText')}
          </p>
        </div>
        <Link href={href} className={cn(buttonClass.primary, 'h-12 shrink-0 px-7')}>
          {t('ctaButton')}
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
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

/** The signed-in applicant's application, or the way to start one. */
function ApplicationPanel({ form, state }: Readonly<{ form: PublicForm; state: ApplicantState }>) {
  const t = useTranslations('merchantOnboarding');
  const tStore = useTranslations('storefront');
  const locale = useLocale();
  const format = useFormatter();
  const withdraw = useWithdrawApplication();
  const [confirming, setConfirming] = useState(false);
  const app = state.application;
  const day = (value: string) =>
    format.dateTime(new Date(`${value.slice(0, 10)}T12:00:00Z`), {
      dateStyle: 'long',
      timeZone: 'UTC',
    });
  const startLink = (label: string) => (
    <Link href="/store/sell/apply" className={cn(buttonClass.primary, 'w-full')}>
      {label}
      <ArrowRight className="h-4 w-4" />
    </Link>
  );
  const canStart = state.canApply && form.open;

  if (!app || app.status === 'WITHDRAWN') {
    if (canStart)
      return (
        <div>
          {app ? (
            <StatusHeader status="WITHDRAWN" reference={app.reference} />
          ) : (
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-shop-soft text-shop-deeper">
              <ClipboardPen className="h-6 w-6" />
            </span>
          )}
          <h2 className={cn('text-xl font-bold text-stone-900', app ? 'mt-6' : 'mt-4 sm:text-2xl')}>
            {t('landing.readyTitle')}
          </h2>
          <p className="mb-5 mt-1.5 text-sm leading-relaxed text-stone-600">
            {t('landing.readyText')}
          </p>
          {startLink(app ? t('status.applyAgain') : t('landing.start'))}
        </div>
      );
    return (
      <div>
        {app ? <StatusHeader status="WITHDRAWN" reference={app.reference} /> : null}
        <h2 className={cn('text-xl font-bold text-stone-900', app && 'mt-6')}>
          {t('landing.closedTitle')}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
          {inLocale(form.closedMessage, locale)}
        </p>
      </div>
    );
  }

  const status = app.status;
  const withdrawable = status === 'DRAFT' || status === 'IN_REVIEW' || status === 'INFO_REQUESTED';
  const requested = form.fields.filter((f) => app.requestedFields.includes(f.key));

  const testSignIn = status === 'APPROVED' && state.testSignIn;

  return (
    <div>
      <StatusHeader
        status={status}
        reference={app.reference}
        text={testSignIn ? t('status.testApprovedText') : undefined}
      />
      {app.submittedAt && status !== 'DRAFT' ? (
        <p className="mt-3 text-xs text-stone-500">
          {t('status.submitted', { date: day(app.submittedAt) })}
        </p>
      ) : null}

      {status === 'DECLINED' && app.declineReasons.length ? (
        <div className="mt-5 rounded-2xl bg-red-50 p-4">
          <p className="text-sm font-semibold text-red-900">{t('status.reasons')}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-red-900">
            {app.declineReasons.map((reason, i) => (
              <li key={i}>{inLocale(reason, locale)}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {app.message && (status === 'DECLINED' || status === 'INFO_REQUESTED') ? (
        <div className="mt-5 rounded-2xl bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">{t('status.message')}</p>
          <p className="mt-1 whitespace-pre-line">{app.message}</p>
          {requested.length ? (
            <p className="mt-2 text-amber-900">
              {t('status.toUpdate')}: {requested.map((f) => inLocale(f.label, locale)).join(' · ')}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-6 space-y-3">
        {status === 'DRAFT' ? startLink(t('status.continue')) : null}
        {status === 'INFO_REQUESTED' ? startLink(t('status.update')) : null}
        {status === 'APPROVED' ? (
          <Link href="/login" className={cn(buttonClass.primary, 'w-full')}>
            {t('status.portal')}
            <ArrowRight className="h-4 w-4" />
          </Link>
        ) : null}
        {testSignIn ? <TestSignIn /> : null}
        {status === 'DECLINED' ? (
          state.reapplyFrom ? (
            <p className="text-sm text-stone-600">
              {t('status.reapplyFrom', { date: day(state.reapplyFrom) })}
            </p>
          ) : canStart ? (
            startLink(t('status.applyAgain'))
          ) : null
        ) : null}

        {withdrawable && !confirming ? (
          <button
            type="button"
            className={cn(buttonClass.ghost, 'w-full text-stone-600')}
            onClick={() => setConfirming(true)}
          >
            {t('status.withdraw')}
          </button>
        ) : null}
        {withdrawable && confirming ? (
          <div className="rounded-2xl border border-stone-200 p-4">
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
                onClick={() =>
                  withdraw.mutate(undefined, { onSuccess: () => setConfirming(false) })
                }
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
        ) : null}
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
    <div className="flex items-start gap-3.5">
      <span
        className={cn(
          'flex h-12 w-12 shrink-0 items-center justify-center rounded-full',
          STATUS_TONE[status],
        )}
      >
        {STATUS_ICON[status]}
      </span>
      <div>
        <h2 className="text-lg font-bold leading-snug text-stone-900">{t(`${status}.title`)}</h2>
        <p className="mt-1 text-sm leading-relaxed text-stone-600">{text ?? t(`${status}.text`)}</p>
        <p className="mt-1.5 font-mono text-xs text-stone-500">{t('reference', { reference })}</p>
      </div>
    </div>
  );
}

function SellSkeleton() {
  return (
    <div className="bg-gradient-to-br from-shop-soft via-[#fff8e7] to-[#fbfaf7]" aria-hidden>
      <div className="mx-auto grid max-w-7xl animate-pulse gap-8 px-4 pb-20 pt-10 sm:px-6 sm:pt-14 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-14 lg:pb-28 lg:pt-16">
        <div className="space-y-5">
          <div className="h-7 w-40 rounded-full bg-white/80" />
          <div className="h-14 w-3/4 rounded-2xl bg-stone-200/70" />
          <div className="h-20 w-full max-w-xl rounded-2xl bg-stone-200/60" />
        </div>
        <div className="h-96 rounded-3xl bg-white/80" />
      </div>
    </div>
  );
}
