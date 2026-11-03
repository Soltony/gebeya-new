'use client';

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
  const data = parse<PolicyPayload>(payload);
  const changes = useMemo(() => {
    const before = policySchema.safeParse(data?.original?.config);
    const after = policySchema.safeParse(data?.updated?.config);
    return before.success && after.success
      ? policyDiff(before.data as RegistrationPolicy, after.data as RegistrationPolicy)
      : null;
  }, [data]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Changes to the registration form and criteria</CardTitle>
        <CardDescription>
          Compared with version {data?.original?.version || '— (the built-in template)'}, in force
          when the change was made. Once approved, it applies to every application submitted
          afterwards.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {data?.updated?.note ? (
          <p className="rounded-md bg-muted/60 p-3 text-sm">
            <span className="font-medium">Maker's note: </span>
            {data.updated.note}
          </p>
        ) : null}
        {changes ? (
          <PolicyDiffList changes={changes} />
        ) : (
          <p className="text-sm text-destructive">This change could not be read.</p>
        )}
      </CardContent>
    </Card>
  );
}

function ApplicationApprovalView({ payload }: Readonly<{ payload: string }>) {
  const data = parse<ApprovalPayload>(payload)?.created;
  if (!data) return <p className="text-sm text-destructive">This approval could not be read.</p>;
  const rows: Array<[string, string]> = [
    ['Business', data.name ?? '—'],
    ['Reference', data.reference ?? '—'],
    ['Contact', data.contactName ?? '—'],
    ['Phone (verified)', data.phone ?? '—'],
    ['E-mail', data.email ?? '—'],
    ['NIB account', data.accountNumber ?? '—'],
    ['Branch', data.branchName ?? '—'],
  ];
  const overrides = data.overrides ?? {};
  return (
    <Card>
      <CardHeader>
        <CardTitle>A reviewer approved this application</CardTitle>
        <CardDescription>
          Approving creates the merchant and, if the settings say so, its merchant user (the
          applicant, who gets the sign-in details by SMS).
        </CardDescription>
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
            <dt className="text-muted-foreground">Evaluation</dt>
            <dd className="col-span-2">
              <OutcomeBadge
                outcome={data.outcome ?? null}
                score={data.score}
                maxScore={data.maxScore}
              />
              {data.policyVersion ? (
                <span className="ml-2 text-xs text-muted-foreground">
                  criteria v{data.policyVersion}
                </span>
              ) : null}
            </dd>
          </div>
          {data.unmet?.length ? (
            <div className="grid grid-cols-3 gap-4 py-2">
              <dt className="text-muted-foreground">Criteria not met</dt>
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
              <dt className="text-muted-foreground">Reviewer's choices</dt>
              <dd className="col-span-2 space-y-0.5">
                {'branchId' in overrides ? (
                  <p>Branch changed{overrides.branchId ? '' : ' to none'}</p>
                ) : null}
                {overrides.bnplEnabled !== undefined ? (
                  <p>Pay later: {overrides.bnplEnabled ? 'on' : 'off'}</p>
                ) : null}
                {overrides.merchantStatus ? <p>Status: {overrides.merchantStatus}</p> : null}
              </dd>
            </div>
          ) : null}
        </dl>
        {data.note ? (
          <p className="rounded-md bg-muted/60 p-3 text-sm">
            <span className="font-medium">Reviewer's note: </span>
            {data.note}
          </p>
        ) : null}
        {data.applicationId ? (
          <Link
            href={`/admin/merchant-applications/${data.applicationId}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Open the application (answers and documents) <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        ) : null}
      </CardContent>
    </Card>
  );
}
