'use client';

import { useLocale, useTranslations } from 'next-intl';
import { AlertTriangle, FileText } from 'lucide-react';
import type { ReactNode } from 'react';
import { Alert, AlertDescription } from '@/shared/shadcn/alert';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { Switch } from '@/shared/shadcn/switch';
import { maxScoreOf } from '../../lib/engine';
import { inLocale, TERMS_TEMPLATE, type RegistrationPolicy } from '../../lib/policy';
import type { BuilderOptions } from '../../types';
import { LocalizedInput, NumberField, Setting } from './shared';

const NONE = '__none';

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: Readonly<{
  label: string;
  hint: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}>) {
  return (
    <label className="flex items-start justify-between gap-4 rounded-md border p-3">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

/**
 * The merchant terms applicants read and accept. A checkbox question shows them
 * when it is set to link to them; each application keeps the policy version
 * it was submitted under, so the terms it accepted are known.
 */
function TermsCard({
  policy,
  readOnly,
  onChange,
}: Readonly<{
  policy: RegistrationPolicy;
  readOnly: boolean;
  onChange: (policy: RegistrationPolicy) => void;
}>) {
  const locale = useLocale();
  const t = useTranslations('merchantOnboarding.settingsEditor');
  const { terms } = policy;
  const setTerms = (next: Partial<RegistrationPolicy['terms']>) =>
    onChange({ ...policy, terms: { ...terms, ...next } });
  const linked = policy.fields.filter((f) => f.type === 'checkbox' && f.showTerms && f.enabled);
  const written = !!terms.body.en.trim();
  return (
    <Card className="xl:col-span-2">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="text-base">{t('merchantTerms')}</CardTitle>
          <CardDescription>{t('whatApplicantsAcceptThey')}</CardDescription>
        </div>
        {!written && !readOnly ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setTerms({ title: { ...TERMS_TEMPLATE.title }, body: { ...TERMS_TEMPLATE.body } })
            }
          >
            <FileText className="mr-1.5 h-4 w-4" />
            {t('startFromTheTemplate')}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {written ? (
          <Alert>
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{t('thisIsLegalText')}</AlertDescription>
          </Alert>
        ) : null}
        <LocalizedInput
          label={t('title')}
          value={terms.title}
          onChange={(title) => setTerms({ title })}
          hint={t('shownAboveTheTerms')}
        />
        <LocalizedInput
          label={t('terms')}
          multiline
          rows={12}
          value={terms.body}
          onChange={(body) => setTerms({ body })}
          hint={t('plainTextLeaveA')}
        />
        <p className="text-sm text-muted-foreground">
          {linked.length ? (
            <>
              {t('shownFrom')}{' '}
              {linked.map((f, i) => (
                <span key={f.key}>
                  {i ? ', ' : ''}“{inLocale(f.label, locale)}”
                </span>
              ))}
            </>
          ) : written ? (
            t('noQuestionLinksTo')
          ) : (
            t('withoutTermsNoRead')
          )}
        </p>
      </CardContent>
    </Card>
  );
}

/** Registration texts, what happens on its own, scoring, and what an approval creates. */
export function SettingsEditor({
  policy,
  options,
  readOnly,
  onChange,
}: Readonly<{
  policy: RegistrationPolicy;
  options: BuilderOptions;
  readOnly: boolean;
  onChange: (policy: RegistrationPolicy) => void;
}>) {
  const locale = useLocale();
  const t = useTranslations('merchantOnboarding.settingsEditor');
  const { decision, approval } = policy;
  const setDecision = (next: Partial<RegistrationPolicy['decision']>) =>
    onChange({ ...policy, decision: { ...decision, ...next } });
  const setScoring = (next: Partial<RegistrationPolicy['decision']['scoring']>) =>
    setDecision({ scoring: { ...decision.scoring, ...next } });
  const setApproval = (next: Partial<RegistrationPolicy['approval']>) =>
    onChange({ ...policy, approval: { ...approval, ...next } });

  return (
    <fieldset disabled={readOnly} className="grid gap-4 xl:grid-cols-2">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">{t('registration')}</CardTitle>
          <CardDescription>{t('theSellOnGebeya')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Toggle
            label={t('acceptApplications')}
            hint={t('offThePageShows')}
            checked={policy.open}
            onChange={(open) => onChange({ ...policy, open })}
          />
          <LocalizedInput
            label={t('pageTitle')}
            required
            value={policy.intro.title}
            onChange={(title) => onChange({ ...policy, intro: { ...policy.intro, title } })}
          />
          <LocalizedInput
            label={t('introduction')}
            multiline
            value={policy.intro.body}
            onChange={(body) => onChange({ ...policy, intro: { ...policy.intro, body } })}
          />
          <LocalizedInput
            label={t('messageWhileClosed')}
            required
            multiline
            rows={2}
            value={policy.closedMessage}
            onChange={(closedMessage) => onChange({ ...policy, closedMessage })}
          />
        </CardContent>
      </Card>

      <TermsCard policy={policy} readOnly={readOnly} onChange={onChange} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('decisions')}</CardTitle>
          <CardDescription>{t('whatHappensWhenAn')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Toggle
            label={t('declineOnItsOwn')}
            hint={t('anApplicationFailingA')}
            checked={decision.autoDecline}
            onChange={(autoDecline) => setDecision({ autoDecline })}
          />
          <Toggle
            label={t('tellApplicantsWhy')}
            hint={t('aDeclinedApplicantSees')}
            checked={decision.showDeclineReasons}
            onChange={(showDeclineReasons) => setDecision({ showDeclineReasons })}
          />
          <Toggle
            label={t('approveOnItsOwn')}
            hint={t('anApplicationMeetingEvery')}
            checked={decision.autoApprove}
            onChange={(autoApprove) => setDecision({ autoApprove })}
          />
          {decision.autoApprove ? (
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{t('noOneLooksAt')}</AlertDescription>
            </Alert>
          ) : null}
          <Toggle
            label={t('twoPeopleApprove')}
            hint={t('aReviewerSApproval')}
            checked={decision.dualControl}
            onChange={(dualControl) => setDecision({ dualControl })}
          />
          <Setting label={t('daysBeforeADeclined')} hint={t('n0AtOnce')} htmlFor="reapply-days">
            <NumberField
              id="reapply-days"
              className="w-32"
              min={0}
              value={decision.reapplyAfterDays}
              onChange={(n) =>
                setDecision({ reapplyAfterDays: Math.max(0, Math.min(365, Math.round(n ?? 0))) })
              }
            />
          </Setting>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('score')}</CardTitle>
          <CardDescription>
            {t('rulesAddTheirPoints', { rules: maxScoreOf(policy.rules) })}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Toggle
            label={t('useAScore')}
            hint={t('reviewersSeeItWith')}
            checked={decision.scoring.enabled}
            onChange={(enabled) => setScoring({ enabled })}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Setting label={t('declineBelow')} hint={t('emptyTheScoreNever')}>
              <NumberField
                value={decision.scoring.declineBelow}
                onChange={(declineBelow) =>
                  setScoring({
                    declineBelow: declineBelow == null ? null : Math.round(declineBelow),
                  })
                }
              />
            </Setting>
            <Setting label={t('approveOnItsOwn2')} hint={t('belowItAReviewer')}>
              <NumberField
                value={decision.scoring.approveFrom}
                onChange={(approveFrom) =>
                  setScoring({ approveFrom: approveFrom == null ? null : Math.round(approveFrom) })
                }
              />
            </Setting>
          </div>
        </CardContent>
      </Card>

      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">{t('whatAnApprovalCreates')}</CardTitle>
          <CardDescription>{t('theMerchantFromThe')}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Setting label={t('merchantStatus')}>
            <Select
              value={approval.merchantStatus}
              onValueChange={(v) => setApproval({ merchantStatus: v as 'ACTIVE' | 'INACTIVE' })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ACTIVE">{t('activeCanSellAt')}</SelectItem>
                <SelectItem value="INACTIVE">{t('inactiveStaffActivateIt')}</SelectItem>
              </SelectContent>
            </Select>
          </Setting>
          <Setting label={t('branchWhenTheApplication')}>
            <Select
              value={approval.defaultBranchId ?? NONE}
              onValueChange={(v) => setApproval({ defaultBranchId: v === NONE ? null : v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value={NONE}>{t('noBranch')}</SelectItem>
                {options.branches.map((b) => (
                  <SelectItem key={b.value} value={b.value}>
                    {inLocale(b.label, locale)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Setting>
          <Toggle
            label={t('payLaterBnplOn')}
            hint={t('theMerchantSProducts')}
            checked={approval.bnplEnabled}
            onChange={(bnplEnabled) => setApproval({ bnplEnabled })}
          />
          <Toggle
            label={t('createTheMerchantUser')}
            hint={t('offStaffAddUsers')}
            checked={approval.createUser}
            onChange={(createUser) => setApproval({ createUser })}
          />
          {approval.createUser ? (
            <Setting label={t('roleOfTheMerchant')} hint={t('whatTheUserMay')}>
              <Select
                value={approval.roleName}
                onValueChange={(roleName) => setApproval({ roleName })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...new Set([approval.roleName, ...options.roles])].map((role) => (
                    <SelectItem key={role} value={role}>
                      {role}
                      {options.roles.includes(role) ? '' : t('notFound')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Setting>
          ) : null}
        </CardContent>
      </Card>
    </fieldset>
  );
}
