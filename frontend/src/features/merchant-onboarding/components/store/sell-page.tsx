'use client';

import {
  ArrowRight,
  BadgeCheck,
  Banknote,
  CircleSlash,
  Clock,
  FileText,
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
  const documents = policy.fields.filter((f) => f.type === 'file');
  const benefits = [
    { icon: Smartphone, title: t('landing.benefitReach'), text: t('landing.benefitReachText') },
    { icon: Banknote, title: t('landing.benefitPaid'), text: t('landing.benefitPaidText') },
    {
      icon: LayoutDashboard,
      title: t('landing.benefitManage'),
      text: t('landing.benefitManageText'),
    },
  ];

  return (
    <div className="pb-8">
      <section className="store-honeycomb border-b border-stone-200/70">
        {/* Phones: title, then the card (the action), then the benefits; wide screens: the card on the right. */}
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[1.2fr_1fr] lg:items-start lg:py-16">
          <div className="store-rise lg:col-start-1 lg:row-start-1">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-shop-deep ring-1 ring-shop/30">
              <Store className="h-3.5 w-3.5" />
              {t('landing.eyebrow')}
            </p>
            <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-stone-900 sm:text-5xl">
              {inLocale(policy.intro.title, locale)}
            </h1>
            {inLocale(policy.intro.body, locale) ? (
              <p className="mt-4 max-w-xl whitespace-pre-line text-base leading-relaxed text-stone-700 sm:text-lg">
                {inLocale(policy.intro.body, locale)}
              </p>
            ) : null}
          </div>

          <div
            className={cn(
              cardClass,
              'store-rise p-6 sm:p-7 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1',
            )}
          >
            {shopper.isLoading || (signedIn && mine.isLoading) ? (
              <div className="flex justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-stone-400" />
              </div>
            ) : signedIn && mine.data ? (
              <ApplicationPanel form={policy} state={mine.data} />
            ) : (
              <>
                <h2 className="text-xl font-bold text-stone-900">
                  {policy.open ? t('landing.verifyTitle') : t('landing.closedTitle')}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
                  {policy.open
                    ? t('landing.verifyText')
                    : `${inLocale(policy.closedMessage, locale)} ${t('landing.checkStatus')}`}
                </p>
                <PhoneVerification className="mt-5" />
              </>
            )}
          </div>

          <ul className="grid gap-4 sm:grid-cols-3 lg:col-start-1 lg:row-start-2 lg:grid-cols-1 xl:grid-cols-3">
            {benefits.map(({ icon: Icon, title, text }) => (
              <li key={title} className="rounded-2xl bg-white/85 p-4 ring-1 ring-stone-200/80">
                <Icon className="h-6 w-6 text-shop-deep" />
                <p className="mt-2 text-sm font-bold text-stone-900">{title}</p>
                <p className="mt-1 text-sm leading-relaxed text-stone-600">{text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className="mx-auto grid max-w-7xl gap-6 px-4 pt-10 sm:px-6 lg:grid-cols-3">
        {policy.requirements.length ? (
          <InfoCard icon={<ShieldCheck className="h-5 w-5" />} title={t('landing.requirements')}>
            <ul className="space-y-2.5">
              {policy.requirements.map((r) => (
                <li key={r.id} className="flex gap-2.5 text-sm text-stone-700">
                  <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  {inLocale(r.message, locale)}
                </li>
              ))}
            </ul>
          </InfoCard>
        ) : null}
        {documents.length ? (
          <InfoCard icon={<FileText className="h-5 w-5" />} title={t('landing.documents')}>
            <ul className="space-y-2.5">
              {documents.map((field) => (
                <li key={field.key} className="flex gap-2.5 text-sm text-stone-700">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-stone-400" />
                  <span>
                    {inLocale(field.label, locale)}
                    {!field.required ? (
                      <span className="text-stone-400"> ({t('apply.optional')})</span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </InfoCard>
        ) : null}
        <InfoCard icon={<Clock className="h-5 w-5" />} title={t('landing.howTitle')}>
          <ol className="space-y-3">
            {[t('landing.how1'), t('landing.how2'), t('landing.how3')].map((step, i) => (
              <li key={step} className="flex items-start gap-2.5 text-sm text-stone-700">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-shop-soft text-[11px] font-bold text-shop-deeper">
                  {i + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
        </InfoCard>
      </div>
    </div>
  );
}

function InfoCard({
  icon,
  title,
  children,
}: Readonly<{ icon: ReactNode; title: string; children: ReactNode }>) {
  return (
    <section className={cn(cardClass, 'p-5 sm:p-6')}>
      <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-stone-900">
        <span className="text-shop-deep">{icon}</span>
        {title}
      </h2>
      {children}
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
          {app ? <StatusHeader status="WITHDRAWN" reference={app.reference} /> : null}
          <h2 className={cn('text-xl font-bold text-stone-900', app && 'mt-6')}>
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
    <div
      className="mx-auto grid max-w-7xl animate-pulse gap-8 px-4 py-16 sm:px-6 lg:grid-cols-[1.2fr_1fr]"
      aria-hidden
    >
      <div className="space-y-4">
        <div className="h-6 w-40 rounded-full bg-stone-200" />
        <div className="h-12 w-3/4 rounded-2xl bg-stone-200" />
        <div className="h-20 w-full rounded-2xl bg-stone-200/70" />
      </div>
      <div className="h-80 rounded-3xl bg-stone-200/70" />
    </div>
  );
}
