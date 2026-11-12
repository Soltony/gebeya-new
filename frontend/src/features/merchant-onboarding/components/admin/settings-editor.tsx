'use client';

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
import { TERMS_TEMPLATE, type RegistrationPolicy } from '../../lib/policy';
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
  const { terms } = policy;
  const setTerms = (next: Partial<RegistrationPolicy['terms']>) =>
    onChange({ ...policy, terms: { ...terms, ...next } });
  const linked = policy.fields.filter((f) => f.type === 'checkbox' && f.showTerms && f.enabled);
  const written = !!terms.body.en.trim();
  return (
    <Card className="xl:col-span-2">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="text-base">Merchant terms</CardTitle>
          <CardDescription>
            What applicants accept. They read it from a checkbox question set to “Link to the
            merchant terms” (Form tab). Each application records the policy version it was submitted
            under, so you can tell which terms it accepted.
          </CardDescription>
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
            Start from the template
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {written ? (
          <Alert>
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>
              This is legal text: have it reviewed before you submit the change for approval.
            </AlertDescription>
          </Alert>
        ) : null}
        <LocalizedInput
          label="Title"
          value={terms.title}
          onChange={(title) => setTerms({ title })}
          hint="Shown above the terms, e.g. “Gebeya merchant terms”."
        />
        <LocalizedInput
          label="Terms"
          multiline
          rows={12}
          value={terms.body}
          onChange={(body) => setTerms({ body })}
          hint="Plain text. Leave a blank line between paragraphs."
        />
        <p className="text-sm text-muted-foreground">
          {linked.length ? (
            <>
              Shown from:{' '}
              {linked.map((f, i) => (
                <span key={f.key}>
                  {i ? ', ' : ''}“{f.label.en}”
                </span>
              ))}
            </>
          ) : written ? (
            'No question links to these terms yet: open the confirmation question in the Form tab and switch on “Link to the merchant terms”.'
          ) : (
            'Without terms, no “Read the merchant terms” link is shown.'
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
          <CardTitle className="text-base">Registration</CardTitle>
          <CardDescription>
            The “Sell on Gebeya” page of the web shop (/store/sell).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Toggle
            label="Accept applications"
            hint="Off: the page shows the message below; applications already started can still be finished when a reviewer asked for changes."
            checked={policy.open}
            onChange={(open) => onChange({ ...policy, open })}
          />
          <LocalizedInput
            label="Page title"
            required
            value={policy.intro.title}
            onChange={(title) => onChange({ ...policy, intro: { ...policy.intro, title } })}
          />
          <LocalizedInput
            label="Introduction"
            multiline
            value={policy.intro.body}
            onChange={(body) => onChange({ ...policy, intro: { ...policy.intro, body } })}
          />
          <LocalizedInput
            label="Message while closed"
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
          <CardTitle className="text-base">Decisions</CardTitle>
          <CardDescription>What happens when an application is submitted.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Toggle
            label="Decline on its own"
            hint="An application failing a “decline” rule (or under the decline score) is declined at once. Off: a reviewer is advised to decline and decides."
            checked={decision.autoDecline}
            onChange={(autoDecline) => setDecision({ autoDecline })}
          />
          <Toggle
            label="Tell applicants why"
            hint="A declined applicant sees the requirements they did not meet (those shown to applicants)."
            checked={decision.showDeclineReasons}
            onChange={(showDeclineReasons) => setDecision({ showDeclineReasons })}
          />
          <Toggle
            label="Approve on its own"
            hint="An application meeting every rule (and the approval score) becomes a merchant at once, without a reviewer."
            checked={decision.autoApprove}
            onChange={(autoApprove) => setDecision({ autoApprove })}
          />
          {decision.autoApprove ? (
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                No one looks at the documents of applications approved on their own. Keep the
                criteria strict (and “review” rules for what needs a human eye).
              </AlertDescription>
            </Alert>
          ) : null}
          <Toggle
            label="Two people approve"
            hint="A reviewer's approval waits in Merchants approvals for a second person, who creates the merchant."
            checked={decision.dualControl}
            onChange={(dualControl) => setDecision({ dualControl })}
          />
          <Setting
            label="Days before a declined applicant may apply again"
            hint="0: at once."
            htmlFor="reapply-days"
          >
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
          <CardTitle className="text-base">Score</CardTitle>
          <CardDescription>
            Rules add their points when met. The best possible score now is{' '}
            {maxScoreOf(policy.rules)}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Toggle
            label="Use a score"
            hint="Reviewers see it with each application; the marks below act on it."
            checked={decision.scoring.enabled}
            onChange={(enabled) => setScoring({ enabled })}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Setting label="Decline below" hint="Empty: the score never declines.">
              <NumberField
                value={decision.scoring.declineBelow}
                onChange={(declineBelow) =>
                  setScoring({
                    declineBelow: declineBelow == null ? null : Math.round(declineBelow),
                  })
                }
              />
            </Setting>
            <Setting
              label="Approve on its own from"
              hint="Below it, a reviewer decides. Empty: no mark."
            >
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
          <CardTitle className="text-base">What an approval creates</CardTitle>
          <CardDescription>
            The merchant (from the built-in questions) and, if you want, its merchant user: the
            applicant, signing in with the phone they verified; the password goes by SMS.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Setting label="Merchant status">
            <Select
              value={approval.merchantStatus}
              onValueChange={(v) => setApproval({ merchantStatus: v as 'ACTIVE' | 'INACTIVE' })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ACTIVE">Active (can sell at once)</SelectItem>
                <SelectItem value="INACTIVE">Inactive (staff activate it)</SelectItem>
              </SelectContent>
            </Select>
          </Setting>
          <Setting label="Branch when the application names none">
            <Select
              value={approval.defaultBranchId ?? NONE}
              onValueChange={(v) => setApproval({ defaultBranchId: v === NONE ? null : v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value={NONE}>No branch</SelectItem>
                {options.branches.map((b) => (
                  <SelectItem key={b.value} value={b.value}>
                    {b.label.en}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Setting>
          <Toggle
            label="Pay later (BNPL) on"
            hint="The merchant's products can be bought on BNPL loans."
            checked={approval.bnplEnabled}
            onChange={(bnplEnabled) => setApproval({ bnplEnabled })}
          />
          <Toggle
            label="Create the merchant user"
            hint="Off: staff add users on the Branch page."
            checked={approval.createUser}
            onChange={(createUser) => setApproval({ createUser })}
          />
          {approval.createUser ? (
            <Setting
              label="Role of the merchant user"
              hint="What the user may do in the portal. Administrator roles are never offered."
            >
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
                      {options.roles.includes(role) ? '' : ' (not found)'}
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
