'use client';

import { useLocale, useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { policySchema, type RegistrationPolicy } from '../../lib/policy';
import { policyDiff } from '../../lib/policy-diff';
import { PolicyDiffList } from './policy-diff-list';
import { OutcomeBadge, Pill } from './shared';

/** Merchants approvals shows these two change types with their own views. */
export const ONBOARDING_ENTITY_TYPES = [
  'MerchantApplication',
  'MerchantRegistrationPolicy',
] as const;

/** English names of the two change types; screens show labels.entity.<type> instead. */
export const ONBOARDING_ENTITY_LABELS: Record<string, string> = {
  MerchantApplication: 'Merchant application',
  MerchantRegistrationPolicy: 'Registration criteria',
};

interface ApprovalPayload {
  created?: {
    applicationId?: string;
    reference?: string;
    phone?: string;
    contactName?: string | null;
    email?: string | null;
    accountNumber?: string | null;
    branchName?: string | null;
    outcome?: 'PASS' | 'REVIEW' | 'DECLINE' | null;
    score?: number | null;
    maxScore?: number | null;
    policyVersion?: number | null;
    unmet?: string[];
    note?: string | null;
    overrides?: { branchId?: string | null; bnplEnabled?: boolean; merchantStatus?: string };
    name?: string;
  };
}

interface PolicyPayload {
  original?: { version?: number; config?: unknown };
  updated?: { config?: unknown; note?: string | null };
}

function parse<T>(payload: string): T | null {
  try {
    return JSON.parse(payload) as T;
  } catch {
    return null;
  }
}

/** What a checker approves: a reviewer's approval of an application, or new criteria. */
export function OnboardingChangeView({
  entityType,
  payload,
}: Readonly<{ entityType: string; payload: string }>) {
  if (entityType === 'MerchantRegistrationPolicy') return <PolicyChangeView payload={payload} />;
  if (entityType === 'MerchantApplication') return <ApplicationApprovalView payload={payload} />;
  return null;
}

function PolicyChangeView({ payload }: Readonly<{ payload: string }>) {
  const locale = useLocale();
  const tm = useTranslations('merchantOnboarding');
  const t = useTranslations('merchantOnboarding.onboardingChangeView');
  const data = parse<PolicyPayload>(payload);
  const changes = useMemo(() => {
    const before = policySchema.safeParse(data?.original?.config);
    const after = policySchema.safeParse(data?.updated?.config);
    return before.success && after.success
      ? policyDiff(before.data as RegistrationPolicy, after.data as RegistrationPolicy, tm, locale)
      : null;
  }, [data, tm, locale]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('changesToTheRegistration')}</CardTitle>
        <CardDescription>
          {t('comparedWithVersion')} {data?.original?.version || t('theBuiltInTemplate')}
          {t('inForceWhenThe')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {data?.updated?.note ? (
          <p className="rounded-md bg-muted/60 p-3 text-sm">
            <span className="font-medium">{t('makerSNote')} </span>
            {data.updated.note}
          </p>
        ) : null}
        {changes ? (
          <PolicyDiffList changes={changes} />
        ) : (
          <p className="text-sm text-destructive">{t('thisChangeCouldNot')}</p>
        )}
      </CardContent>
    </Card>
  );
}

function ApplicationApprovalView({ payload }: Readonly<{ payload: string }>) {
  const t = useTranslations('merchantOnboarding.onboardingChangeView');
  const data = parse<ApprovalPayload>(payload)?.created;
  if (!data) return <p className="text-sm text-destructive">{t('thisApprovalCouldNot')}</p>;
  const rows: Array<[string, string]> = [
    [t('rowBusiness'), data.name ?? '—'],
    [t('rowReference'), data.reference ?? '—'],
    [t('rowContact'), data.contactName ?? '—'],
    [t('rowPhoneVerified'), data.phone ?? '—'],
    [t('rowEmail'), data.email ?? '—'],
    [t('rowNibAccount'), data.accountNumber ?? '—'],
    [t('rowBranch'), data.branchName ?? '—'],
  ];
  const overrides = data.overrides ?? {};
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('aReviewerApprovedThis')}</CardTitle>
        <CardDescription>{t('approvingCreatesTheMerchant')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="divide-y text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="grid grid-cols-3 gap-4 py-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="col-span-2 font-medium break-all">{value}</dd>
            </div>
          ))}
          <div className="grid grid-cols-3 gap-4 py-2">
            <dt className="text-muted-foreground">{t('evaluation')}</dt>
            <dd className="col-span-2">
              <OutcomeBadge
                outcome={data.outcome ?? null}
                score={data.score}
                maxScore={data.maxScore}
              />
              {data.policyVersion ? (
                <span className="ml-2 text-xs text-muted-foreground">
                  {t('criteriaV', { policyVersion: data.policyVersion })}
                </span>
              ) : null}
            </dd>
          </div>
          {data.unmet?.length ? (
            <div className="grid grid-cols-3 gap-4 py-2">
              <dt className="text-muted-foreground">{t('criteriaNotMet')}</dt>
              <dd className="col-span-2 flex flex-wrap gap-1.5">
                {data.unmet.map((name) => (
                  <Pill key={name} variant="outline" className="border-red-300 text-red-800">
                    {name}
                  </Pill>
                ))}
              </dd>
            </div>
          ) : null}
          {Object.keys(overrides).length ? (
            <div className="grid grid-cols-3 gap-4 py-2">
              <dt className="text-muted-foreground">{t('reviewerSChoices')}</dt>
              <dd className="col-span-2 space-y-0.5">
                {'branchId' in overrides ? (
                  <p>
                    {t('branchChanged')}
                    {overrides.branchId ? '' : t('toNone')}
                  </p>
                ) : null}
                {overrides.bnplEnabled !== undefined ? (
                  <p>{t('payLater', { state: overrides.bnplEnabled ? 'on' : 'off' })}</p>
                ) : null}
                {overrides.merchantStatus ? (
                  <p>{t('status', { merchantStatus: overrides.merchantStatus })}</p>
                ) : null}
              </dd>
            </div>
          ) : null}
        </dl>
        {data.note ? (
          <p className="rounded-md bg-muted/60 p-3 text-sm">
            <span className="font-medium">{t('reviewerSNote')} </span>
            {data.note}
          </p>
        ) : null}
        {data.applicationId ? (
          <Link
            href={`/admin/merchant-applications/${data.applicationId}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {t('openTheApplicationAnswers')} <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        ) : null}
      </CardContent>
    </Card>
  );
}
