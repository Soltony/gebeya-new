'use client';

import { useOnboardingVocab, useRuleName } from './use-vocab';
import { useLocale, useTranslations } from 'next-intl';
import type { Translate } from '@/shared/i18n/translate';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  CircleDashed,
  Clock,
  FileText,
  KeyRound,
  Loader2,
  MessageSquarePlus,
  MessageSquareText,
  RefreshCw,
  Send,
  Store,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/shared/shadcn/alert';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Checkbox } from '@/shared/shadcn/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { Switch } from '@/shared/shadcn/switch';
import { Textarea } from '@/shared/shadcn/textarea';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { cn } from '@/shared/gebeya/lib/utils';
import { InfoList } from '@/shared/ui/info-list';
import {
  staffFileUrl,
  useApplication,
  useApplicationAction,
  useTestSignIn,
  type ApplicationAction,
} from '../../hooks/use-onboarding-admin';
import { isMissing, type AnswerValue } from '../../lib/engine';
import { inLocale, isFactKey, orderedFields, type FieldDef } from '../../lib/policy';
import type {
  ApplicationDetail,
  ApplicationEvent,
  ApplicationFile,
  ResolvedOption,
} from '../../types';
import { OutcomeBadge, StatusBadge, formatDateTime, Pill } from './shared';

const KEEP = '__keep';
const NONE = '__none';

/*
 * Event names, findings and recommendations are under
 * merchantOnboarding.labels (event.<TYPE>, finding.<X>, recommendation.<X>).
 */

const localPhone = (phone: string) => (phone.startsWith('251') ? `0${phone.slice(3)}` : phone);

/** /admin/merchant-applications/[id] */
export function ApplicationDetailPage({ id }: Readonly<{ id: string }>) {
  const tr = useTranslations('merchantOnboarding.applicationDetailPage');
  const detail = useApplication(id);
  if (detail.isLoading)
    return (
      <div className="flex flex-1 items-center justify-center p-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  if (!detail.data)
    return (
      <div className="flex-1 space-y-3 p-8 pt-6">
        <BackLink />
        <p className="text-muted-foreground">{tr('thisApplicationWasNot')}</p>
      </div>
    );
  return <Detail data={detail.data} />;
}

function BackLink() {
  const tr = useTranslations('merchantOnboarding.applicationDetailPage');
  return (
    <Button variant="ghost" asChild className="-ml-3 gap-2">
      <Link href="/admin/merchant-applications">
        <ArrowLeft className="h-4 w-4" /> {tr('merchantApplications')}
      </Link>
    </Button>
  );
}

/**
 * Development SMS bypass only: the sign-in details the approval SMS would have
 * carried, for testing the merchant portal. The approval's password is not
 * kept, so each request sets a new temporary one.
 */
function TestSignInPanel({ id }: Readonly<{ id: string }>) {
  const tr = useTranslations('merchantOnboarding.applicationDetailPage');
  const { toast } = useToast();
  const signIn = useTestSignIn(id);
  const details = signIn.data;
  const show = () =>
    signIn.mutate(undefined, {
      onError: (error) =>
        toast({
          title: tr('notDone'),
          description: error instanceof Error ? error.message : tr('pleaseTryAgain'),
          variant: 'destructive',
        }),
    });
  return (
    <div className="mt-3 space-y-3">
      {details ? (
        <InfoList
          className="rounded-md border border-emerald-200 bg-background p-3 text-foreground"
          items={[
            {
              id: 'url',
              label: tr('signInAt'),
              value: (
                <Link href="/login" className="font-medium underline-offset-4 hover:underline">
                  {`${window.location.origin}/login`}
                </Link>
              ),
            },
            {
              id: 'phone',
              label: tr('phone'),
              value: details.phoneNumber,
              mono: true,
              copy: details.phoneNumber,
            },
            {
              id: 'password',
              label: tr('temporaryPassword'),
              value: details.password,
              mono: true,
              copy: details.password,
            },
          ]}
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button size="sm" variant="outline" disabled={signIn.isPending} onClick={show}>
          {signIn.isPending ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <KeyRound className="mr-1 h-4 w-4" />
          )}
          {details ? tr('newTemporaryPassword') : tr('showSignInDetails')}
        </Button>
        <span className="text-xs text-muted-foreground">{tr('eachRequestSetsA')}</span>
      </div>
    </div>
  );
}

type DialogKind = 'approve' | 'request-info' | 'decline' | null;

function Detail({ data }: Readonly<{ data: ApplicationDetail }>) {
  const ruleName = useRuleName();
  const locale = useLocale();
  const vocab = useOnboardingVocab();
  const tLabels = useTranslations('merchantOnboarding.labels');
  const tr = useTranslations('merchantOnboarding.applicationDetailPage');
  const { toast } = useToast();
  const { application: app, actions } = data;
  const action = useApplicationAction(app.id);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const run = (request: ApplicationAction, done: string) =>
    action.mutate(request, {
      onSuccess: () => {
        setDialog(null);
        toast({ title: done });
      },
      onError: (error) =>
        toast({
          title: tr('notDone'),
          description: error instanceof Error ? error.message : tr('pleaseTryAgain'),
          variant: 'destructive',
        }),
    });
  const evaluation = app.evaluation;
  const outdated = app.policyVersion != null && app.policyVersion !== data.currentVersion;

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <BackLink />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-3xl font-bold tracking-tight">
              {app.businessName ?? app.reference}
            </h2>
            <StatusBadge status={app.status} />
          </div>
          <p className="font-mono text-sm text-muted-foreground">{app.reference}</p>
          {evaluation ? (
            <OutcomeBadge
              outcome={evaluation.outcome}
              score={evaluation.score}
              maxScore={evaluation.maxScore}
            />
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {actions.reevaluate ? (
            <Button
              variant="outline"
              disabled={action.isPending}
              onClick={() => run({ kind: 'reevaluate' }, tr('doneReevaluated'))}
            >
              <RefreshCw className="mr-1 h-4 w-4" /> {tr('evaluateAgain')}
            </Button>
          ) : null}
          {actions.requestInfo ? (
            <Button variant="outline" onClick={() => setDialog('request-info')}>
              <MessageSquareText className="mr-1 h-4 w-4" /> {tr('askForInformation')}
            </Button>
          ) : null}
          {actions.decline ? (
            <Button
              variant="outline"
              className="text-destructive hover:text-destructive"
              onClick={() => setDialog('decline')}
            >
              <XCircle className="mr-1 h-4 w-4" /> {tr('block')}
            </Button>
          ) : null}
          {actions.approve ? (
            <Button
              className="bg-emerald-600 text-white hover:bg-emerald-700"
              onClick={() => setDialog('approve')}
            >
              <Check className="mr-1 h-4 w-4" /> {tr('approve')}
            </Button>
          ) : null}
        </div>
      </div>

      {app.status === 'APPROVAL_PENDING' && app.pendingChangeId ? (
        <Alert className="border-violet-300 bg-violet-50">
          <Clock className="h-4 w-4" />
          <AlertTitle>{tr('waitingForASecond')}</AlertTitle>
          <AlertDescription>
            {tr('theApprovalIsIn')}{' '}
            <Link
              href={`/admin/merchants-approvals/${app.pendingChangeId}`}
              className="font-medium underline-offset-4 hover:underline"
            >
              {tr('merchantsApprovals')}
            </Link>
            {tr('theMerchantIsCreated')}
          </AlertDescription>
        </Alert>
      ) : null}

      {data.merchant ? (
        <Alert className="border-emerald-300 bg-emerald-50">
          <Store className="h-4 w-4" />
          <AlertTitle>{tr('merchantCreated', { name: data.merchant.name })}</AlertTitle>
          <AlertDescription>
            {tr('status', { status: data.merchant.status })}{' '}
            {data.testSignIn
              ? tr('testModeSmsBypass')
              : app.userId
                ? tr('theApplicantReceivedThe')
                : ''}
            {data.testSignIn ? <TestSignInPanel id={app.id} /> : null}
          </AlertDescription>
        </Alert>
      ) : null}

      {app.applicantMessage && (app.status === 'INFO_REQUESTED' || app.status === 'DECLINED') ? (
        <Alert>
          <MessageSquareText className="h-4 w-4" />
          <AlertTitle>
            {app.status === 'DECLINED' ? tr('reasonGivenToThe') : tr('askedOfTheApplicant')}
          </AlertTitle>
          <AlertDescription className="whitespace-pre-line">
            {app.applicantMessage}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-4">
          <Answers data={data} />
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{tr('evaluation')}</CardTitle>
              <CardDescription>
                {evaluation
                  ? tr('criteriaVersionOn', {
                      policyVersion: app.policyVersion ?? '',
                      today: evaluation.today,
                    })
                  : tr('notEvaluatedYetA')}
                {outdated ? tr('versionIsNowIn', { currentVersion: data.currentVersion }) : ''}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.recommendation ? (
                <p className="rounded-md bg-muted/60 p-3 text-sm">
                  <span className="font-medium">{tr('advice')} </span>
                  {tLabels(`recommendation.${data.recommendation}`)}
                </p>
              ) : null}
              {evaluation?.rules.map((rule) => (
                <details
                  key={rule.id}
                  className="rounded-md border p-3"
                  open={rule.status === 'NOT_MET' && rule.onFail !== 'NONE'}
                >
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 text-sm">
                    {rule.status === 'MET' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : rule.status === 'NOT_MET' ? (
                      <XCircle
                        className={cn(
                          'h-4 w-4',
                          rule.onFail === 'NONE' ? 'text-stone-400' : 'text-red-600',
                        )}
                      />
                    ) : (
                      <CircleDashed className="h-4 w-4 text-muted-foreground" />
                    )}
                    <span className="font-medium">{ruleName(rule)}</span>
                    {rule.status === 'NOT_MET' && rule.onFail !== 'NONE' ? (
                      <Pill
                        variant="outline"
                        className={
                          rule.onFail === 'DECLINE'
                            ? 'border-red-300 text-red-800'
                            : 'border-amber-300 text-amber-900'
                        }
                      >
                        {tLabels(`finding.${rule.onFail}`)}
                      </Pill>
                    ) : null}
                    {rule.points ? <Pill variant="secondary">+{rule.points}</Pill> : null}
                    {rule.status === 'NOT_APPLICABLE' ? (
                      <span className="text-xs text-muted-foreground">{tr('doesNotApply')}</span>
                    ) : null}
                  </summary>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {inLocale(rule.message, locale)}
                  </p>
                  <ul className="mt-2 space-y-1 text-xs">
                    {rule.tests.map((t, i) => (
                      <li key={i} className="flex gap-2">
                        <span className={t.passed ? 'text-emerald-600' : 'text-red-600'}>
                          {t.passed ? '✓' : '✗'}
                        </span>
                        <span className="text-muted-foreground">
                          {t.test} —{' '}
                          <span className="text-foreground">
                            {tr('seen', { actual: t.actual })}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
              {evaluation && Object.keys(evaluation.facts).length ? (
                <div className="rounded-md border p-3">
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {tr('factsLookedUp')}
                  </p>
                  <ul className="space-y-1 text-sm">
                    {Object.entries(evaluation.facts).map(([key, value]) => (
                      <li key={key} className="flex justify-between gap-3">
                        <span className="text-muted-foreground">
                          {isFactKey(key) ? vocab.fact(key) : key}
                        </span>
                        <span className="font-medium">
                          {typeof value === 'boolean'
                            ? value
                              ? tr('yes')
                              : tr('no')
                            : String(value ?? '—')}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{tr('applicant')}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-2 text-sm">
                <Row label={tr('phoneVerified')}>{localPhone(app.phone)}</Row>
                <Row label={tr('contact')}>{app.contactName ?? '—'}</Row>
                <Row label="E-mail">{app.email ?? '—'}</Row>
                <Row label={tr('branch')}>{app.branchName ?? '—'}</Row>
                <Row label={tr('started')}>{formatDateTime(app.createdAt, locale)}</Row>
                <Row label={tr('submitted')}>{formatDateTime(app.submittedAt, locale)}</Row>
                {app.decidedAt ? (
                  <Row label={tr('decided')}>{formatDateTime(app.decidedAt, locale)}</Row>
                ) : null}
              </dl>
            </CardContent>
          </Card>

          <History
            data={data}
            canNote={actions.note}
            onNote={(message) => run({ kind: 'notes', body: { message } }, tr('doneNoteAdded'))}
            busy={action.isPending}
          />
        </div>
      </div>

      <ApproveDialog
        open={dialog === 'approve'}
        data={data}
        busy={action.isPending}
        onClose={() => setDialog(null)}
        onApprove={(body) =>
          run(
            { kind: 'approve', body },
            data.dualControl ? tr('doneSentToApprovals') : tr('doneApproved'),
          )
        }
      />
      <RequestInfoDialog
        open={dialog === 'request-info'}
        data={data}
        busy={action.isPending}
        onClose={() => setDialog(null)}
        onSend={(body) => run({ kind: 'request-info', body }, tr('doneInfoRequested'))}
      />
      <DeclineDialog
        open={dialog === 'decline'}
        busy={action.isPending}
        onClose={() => setDialog(null)}
        onDecline={(reason) => run({ kind: 'decline', body: { reason } }, tr('doneDeclined'))}
      />
    </div>
  );
}

function Row({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium break-all">{children}</dd>
    </div>
  );
}

/** An answer as staff read it: choices by name, amounts in Birr. */
function shownAnswer(
  field: FieldDef,
  value: AnswerValue | undefined,
  options: ResolvedOption[],
  tr: Translate,
  locale: string,
): ReactNode {
  if (value === undefined || value === null || isMissing(value))
    return <span className="text-muted-foreground">{tr('notAnswered')}</span>;
  const label = (v: string) => {
    const option = options.find((o) => o.value === v);
    return option ? inLocale(option.label, locale) || v : v;
  };
  if (typeof value === 'boolean') return value ? tr('yes') : tr('no');
  if (Array.isArray(value)) return value.map(label).join(', ');
  if (field.type === 'select') return label(String(value));
  if (typeof value === 'number')
    return field.type === 'money'
      ? tr('birr', { amount: value.toLocaleString('en-US') })
      : value.toLocaleString('en-US');
  return <span className="whitespace-pre-line">{String(value)}</span>;
}

function FileLinks({ appId, files }: Readonly<{ appId: string; files: ApplicationFile[] }>) {
  const tr = useTranslations('merchantOnboarding.applicationDetailPage');
  if (!files.length) return <span className="text-muted-foreground">{tr('noFile')}</span>;
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((file) => (
        <a
          key={file.id}
          href={staffFileUrl(appId, file.id)}
          target="_blank"
          rel="noreferrer"
          className="group flex w-40 flex-col overflow-hidden rounded-md border hover:border-primary"
          title={file.fileName}
        >
          {file.contentType.startsWith('image/') ? (
            // eslint-disable-next-line @next/next/no-img-element -- a private document, streamed by the BFF
            <img
              src={staffFileUrl(appId, file.id)}
              alt={file.fileName}
              className="h-24 w-full object-cover"
            />
          ) : (
            <span className="flex h-24 items-center justify-center bg-muted">
              <FileText className="h-8 w-8 text-muted-foreground" />
            </span>
          )}
          <span className="truncate px-2 py-1 text-xs group-hover:underline">{file.fileName}</span>
        </a>
      ))}
    </div>
  );
}

function Answers({ data }: Readonly<{ data: ApplicationDetail }>) {
  const locale = useLocale();
  const tr = useTranslations('merchantOnboarding.applicationDetailPage');
  const { application: app, form, files, choices } = data;
  const fields = orderedFields(form);
  const flagged = new Set(app.requestedFields);
  return (
    <>
      {form.sections.map((section) => {
        const shown = fields.filter(
          (f) =>
            f.section === section.id &&
            (f.type === 'file'
              ? files.some((file) => file.fieldKey === f.key)
              : f.key in app.answers || (f.enabled && f.required && !f.visibleWhen)),
        );
        if (!shown.length) return null;
        return (
          <Card key={section.id}>
            <CardHeader>
              <CardTitle className="text-base">{inLocale(section.title, locale)}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y">
                {shown.map((field) => (
                  <div
                    key={field.key}
                    className="grid gap-1 py-2.5 sm:grid-cols-[2fr_3fr] sm:gap-4"
                  >
                    <dt className="text-sm text-muted-foreground">
                      {inLocale(field.label, locale)}
                      {flagged.has(field.key) ? (
                        <Pill
                          variant="outline"
                          className="ml-2 border-amber-300 text-[10px] text-amber-800"
                        >
                          {tr('askedToUpdate')}
                        </Pill>
                      ) : null}
                      {field.internalNote ? (
                        <span className="mt-0.5 block text-xs italic">{field.internalNote}</span>
                      ) : null}
                    </dt>
                    <dd className="text-sm font-medium break-words">
                      {field.type === 'file' ? (
                        <FileLinks
                          appId={app.id}
                          files={files.filter((f) => f.fieldKey === field.key)}
                        />
                      ) : (
                        shownAnswer(
                          field,
                          app.answers[field.key],
                          choices[field.key] ?? [],
                          tr,
                          locale,
                        )
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        );
      })}
    </>
  );
}

function eventDetails(event: ApplicationEvent, tr: Translate): string | null {
  const d = event.details;
  if (!d) return null;
  if (event.type === 'SUBMITTED' || event.type === 'RESUBMITTED')
    return d.score != null
      ? tr('eventCriteriaScore', {
          version: String(d.policyVersion),
          outcome: String(d.outcome),
          score: String(d.score),
        })
      : tr('eventCriteria', { version: String(d.policyVersion), outcome: String(d.outcome) });
  if (event.type === 'REEVALUATED')
    return `v${String(d.fromVersion)} → v${String(d.toVersion)}: ${String(d.previousOutcome)} → ${String(d.outcome)}`;
  if (event.type === 'APPROVED' && d.merchantName)
    return tr('eventMerchant', { name: String(d.merchantName) });
  if (event.type === 'INFO_REQUESTED' && Array.isArray(d.fields) && d.fields.length)
    return tr('eventQuestions', { questions: (d.fields as string[]).join(', ') });
  return null;
}

function History({
  data,
  canNote,
  onNote,
  busy,
}: Readonly<{
  data: ApplicationDetail;
  canNote: boolean;
  onNote: (message: string) => void;
  busy: boolean;
}>) {
  const locale = useLocale();
  const tLabels = useTranslations('merchantOnboarding.labels');
  const tr = useTranslations('merchantOnboarding.applicationDetailPage');
  const [note, setNote] = useState('');
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{tr('history')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="space-y-3">
          {[...data.events].reverse().map((event) => (
            <li key={event.id} className="border-l-2 pl-3 text-sm">
              <p className="font-medium">{tLabels(`event.${event.type}`)}</p>
              <p className="text-xs text-muted-foreground">
                {event.actorType === 'APPLICANT'
                  ? tr('applicant')
                  : event.actorType === 'SYSTEM'
                    ? tr('automatic')
                    : (event.actorName ?? tr('staff'))}{' '}
                · {formatDateTime(event.createdAt, locale)}
              </p>
              {event.message ? <p className="mt-1 whitespace-pre-line">{event.message}</p> : null}
              {eventDetails(event, tr) ? (
                <p className="mt-0.5 text-xs text-muted-foreground">{eventDetails(event, tr)}</p>
              ) : null}
            </li>
          ))}
        </ol>
        {canNote ? (
          <div className="space-y-2">
            <Textarea
              rows={2}
              placeholder={tr('internalNoteNeverShown')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={!note.trim() || busy}
              onClick={() => {
                onNote(note.trim());
                setNote('');
              }}
            >
              <MessageSquarePlus className="mr-1 h-4 w-4" /> {tr('addNote')}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ApproveDialog({
  open,
  data,
  busy,
  onClose,
  onApprove,
}: Readonly<{
  open: boolean;
  data: ApplicationDetail;
  busy: boolean;
  onClose: () => void;
  onApprove: (body: {
    note: string | null;
    branchId?: string | null;
    bnplEnabled?: boolean;
    merchantStatus?: 'ACTIVE' | 'INACTIVE';
  }) => void;
}>) {
  const ruleName = useRuleName();
  const locale = useLocale();
  const tr = useTranslations('merchantOnboarding.applicationDetailPage');
  const [note, setNote] = useState('');
  const [branch, setBranch] = useState(KEEP);
  const [bnpl, setBnpl] = useState<boolean | null>(null);
  const [status, setStatus] = useState(KEEP);
  const branches = data.choices.branchId ?? [];
  const unmet =
    data.application.evaluation?.rules.filter(
      (r) => r.status === 'NOT_MET' && r.onFail !== 'NONE',
    ) ?? [];
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {data.dualControl ? tr('approveSendForA') : tr('approveAndCreateThe')}
          </DialogTitle>
          <DialogDescription>
            {data.dualControl ? tr('theApprovalGoesTo') : tr('theMerchantAndIts')}
          </DialogDescription>
        </DialogHeader>
        {unmet.length ? (
          <Alert variant="destructive">
            <AlertTitle>{tr('criteriaNotMet')}</AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-5">
                {unmet.map((r) => (
                  <li key={r.id}>{ruleName(r)}</li>
                ))}
              </ul>
              {tr('sayWhyYouApprove')}
            </AlertDescription>
          </Alert>
        ) : null}
        <div className="space-y-3">
          {branches.length ? (
            <div className="space-y-1.5">
              <label className="text-sm font-medium">{tr('branch')}</label>
              <Select value={branch} onValueChange={setBranch}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value={KEEP}>
                    {tr('asApplied', { branchName: data.application.branchName ?? tr('noneWord') })}
                  </SelectItem>
                  <SelectItem value={NONE}>{tr('noBranch')}</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.value} value={b.value}>
                      {inLocale(b.label, locale)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <label className="text-sm font-medium">{tr('merchantStatus')}</label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={KEEP}>
                  {tr('asTheSettingsSay', {
                    status:
                      data.approvalDefaults.merchantStatus === 'ACTIVE' ? 'active' : 'inactive',
                  })}
                </SelectItem>
                <SelectItem value="ACTIVE">{tr('active')}</SelectItem>
                <SelectItem value="INACTIVE">{tr('inactive')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">
            {tr('payLaterBnplOn')}
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              {bnpl == null ? tr('asTheSettingsSay2') : null}
              <Switch
                checked={bnpl ?? data.approvalDefaults.bnplEnabled}
                onCheckedChange={setBnpl}
              />
            </span>
          </label>
          <Textarea
            rows={3}
            placeholder={tr('noteOptionalShownTo')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {tr('cancel')}
          </Button>
          <Button
            className="bg-emerald-600 text-white hover:bg-emerald-700"
            disabled={busy}
            onClick={() =>
              onApprove({
                note: note.trim() || null,
                ...(branch !== KEEP && { branchId: branch === NONE ? null : branch }),
                ...(bnpl != null && { bnplEnabled: bnpl }),
                ...(status !== KEEP && { merchantStatus: status as 'ACTIVE' | 'INACTIVE' }),
              })
            }
          >
            {busy ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : data.dualControl ? (
              <Send className="mr-1 h-4 w-4" />
            ) : (
              <Check className="mr-1 h-4 w-4" />
            )}
            {data.dualControl ? tr('sendForApproval') : tr('approve')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RequestInfoDialog({
  open,
  data,
  busy,
  onClose,
  onSend,
}: Readonly<{
  open: boolean;
  data: ApplicationDetail;
  busy: boolean;
  onClose: () => void;
  onSend: (body: { message: string; fields: string[] }) => void;
}>) {
  const locale = useLocale();
  const tr = useTranslations('merchantOnboarding.applicationDetailPage');
  const [message, setMessage] = useState('');
  const [fields, setFields] = useState<string[]>([]);
  const questions = orderedFields(data.form).filter((f) => f.enabled);
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{tr('askForInformation')}</DialogTitle>
          <DialogDescription>{tr('theApplicantGetsYour')}</DialogDescription>
        </DialogHeader>
        <Textarea
          rows={4}
          placeholder={tr('whatShouldTheApplicant')}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{tr('questionsToUpdateMarked')}</p>
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-2">
            {questions.map((q) => (
              <label key={q.key} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={fields.includes(q.key)}
                  onCheckedChange={(on) =>
                    setFields(on ? [...fields, q.key] : fields.filter((k) => k !== q.key))
                  }
                />
                {inLocale(q.label, locale)}
              </label>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {tr('cancel')}
          </Button>
          <Button
            disabled={busy || message.trim().length < 5}
            onClick={() => onSend({ message: message.trim(), fields })}
          >
            {busy ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-1 h-4 w-4" />
            )}
            {tr('send')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeclineDialog({
  open,
  busy,
  onClose,
  onDecline,
}: Readonly<{
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onDecline: (reason: string) => void;
}>) {
  const tr = useTranslations('merchantOnboarding.applicationDetailPage');
  const [reason, setReason] = useState('');
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{tr('blockTheApplication')}</DialogTitle>
          <DialogDescription>{tr('theApplicantReadsYour')}</DialogDescription>
        </DialogHeader>
        <Textarea
          rows={4}
          placeholder={tr('reasonWrittenForThe')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {tr('cancel')}
          </Button>
          <Button
            variant="destructive"
            disabled={busy || reason.trim().length < 5}
            onClick={() => onDecline(reason.trim())}
          >
            {busy ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <XCircle className="mr-1 h-4 w-4" />
            )}
            {tr('block')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
