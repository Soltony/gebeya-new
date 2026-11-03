'use client';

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
import { FACTS, isFactKey, orderedFields, type FieldDef } from '../../lib/policy';
import type {
  ApplicationDetail,
  ApplicationEvent,
  ApplicationFile,
  EventType,
  ResolvedOption,
} from '../../types';
import { OutcomeBadge, StatusBadge, formatDateTime, Pill } from './shared';

const KEEP = '__keep';
const NONE = '__none';

const EVENT_LABELS: Record<EventType, string> = {
  CREATED: 'Started the application',
  SUBMITTED: 'Submitted',
  RESUBMITTED: 'Submitted again',
  INFO_REQUESTED: 'Asked for more information',
  REEVALUATED: 'Evaluated again',
  NOTE: 'Note',
  APPROVAL_SUBMITTED: 'Approved — waiting for a second person',
  APPROVAL_REJECTED: 'Approval rejected by the checker',
  APPROVED: 'Approved — merchant created',
  DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn by the applicant',
};

/** What a rule not met means for this application. */
const FINDING_LABELS = { DECLINE: 'Grounds to decline', REVIEW: 'Needs review' } as const;

const RECOMMENDATION_TEXT = {
  APPROVE: 'Meets every criterion: approve.',
  REVIEW: 'Needs your judgement: see the criteria not met.',
  DECLINE: 'Fails a requirement: decline, unless you have a reason not to.',
} as const;

const localPhone = (phone: string) => (phone.startsWith('251') ? `0${phone.slice(3)}` : phone);

/** /admin/merchant-applications/[id] */
export function ApplicationDetailPage({ id }: Readonly<{ id: string }>) {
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
        <p className="text-muted-foreground">This application was not found.</p>
      </div>
    );
  return <Detail data={detail.data} />;
}

function BackLink() {
  return (
    <Button variant="ghost" asChild className="-ml-3 gap-2">
      <Link href="/admin/merchant-applications">
        <ArrowLeft className="h-4 w-4" /> Merchant applications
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
  const { toast } = useToast();
  const signIn = useTestSignIn(id);
  const details = signIn.data;
  const show = () =>
    signIn.mutate(undefined, {
      onError: (error) =>
        toast({
          title: 'Not done',
          description: error instanceof Error ? error.message : 'Please try again.',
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
              label: 'Sign in at',
              value: (
                <Link href="/login" className="font-medium underline-offset-4 hover:underline">
                  {`${window.location.origin}/login`}
                </Link>
              ),
            },
            {
              id: 'phone',
              label: 'Phone',
              value: details.phoneNumber,
              mono: true,
              copy: details.phoneNumber,
            },
            {
              id: 'password',
              label: 'Temporary password',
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
          {details ? 'New temporary password' : 'Show sign-in details'}
        </Button>
        <span className="text-xs text-muted-foreground">
          Each request sets a new temporary password; the merchant chooses their own at first
          sign-in.
        </span>
      </div>
    </div>
  );
}

type DialogKind = 'approve' | 'request-info' | 'decline' | null;

function Detail({ data }: Readonly<{ data: ApplicationDetail }>) {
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
          title: 'Not done',
          description: error instanceof Error ? error.message : 'Please try again.',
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
              onClick={() =>
                run({ kind: 'reevaluate' }, 'Evaluated again with the criteria in force')
              }
            >
              <RefreshCw className="mr-1 h-4 w-4" /> Evaluate again
            </Button>
          ) : null}
          {actions.requestInfo ? (
            <Button variant="outline" onClick={() => setDialog('request-info')}>
              <MessageSquareText className="mr-1 h-4 w-4" /> Ask for information
            </Button>
          ) : null}
          {actions.decline ? (
            <Button
              variant="outline"
              className="text-destructive hover:text-destructive"
              onClick={() => setDialog('decline')}
            >
              <XCircle className="mr-1 h-4 w-4" /> Decline
            </Button>
          ) : null}
          {actions.approve ? (
            <Button
              className="bg-emerald-600 text-white hover:bg-emerald-700"
              onClick={() => setDialog('approve')}
            >
              <Check className="mr-1 h-4 w-4" /> Approve
            </Button>
          ) : null}
        </div>
      </div>

      {app.status === 'APPROVAL_PENDING' && app.pendingChangeId ? (
        <Alert className="border-violet-300 bg-violet-50">
          <Clock className="h-4 w-4" />
          <AlertTitle>Waiting for a second person</AlertTitle>
          <AlertDescription>
            The approval is in{' '}
            <Link
              href={`/admin/merchants-approvals/${app.pendingChangeId}`}
              className="font-medium underline-offset-4 hover:underline"
            >
              Merchants approvals
            </Link>
            ; the merchant is created when it is approved there.
          </AlertDescription>
        </Alert>
      ) : null}

      {data.merchant ? (
        <Alert className="border-emerald-300 bg-emerald-50">
          <Store className="h-4 w-4" />
          <AlertTitle>Merchant “{data.merchant.name}” created</AlertTitle>
          <AlertDescription>
            Status {data.merchant.status}.{' '}
            {data.testSignIn
              ? 'Test mode (SMS bypass): no SMS went out, so the applicant has no sign-in details yet.'
              : app.userId
                ? 'The applicant received the sign-in details by SMS.'
                : ''}
            {data.testSignIn ? <TestSignInPanel id={app.id} /> : null}
          </AlertDescription>
        </Alert>
      ) : null}

      {app.applicantMessage && (app.status === 'INFO_REQUESTED' || app.status === 'DECLINED') ? (
        <Alert>
          <MessageSquareText className="h-4 w-4" />
          <AlertTitle>
            {app.status === 'DECLINED' ? 'Reason given to the applicant' : 'Asked of the applicant'}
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
              <CardTitle className="text-base">Evaluation</CardTitle>
              <CardDescription>
                {evaluation
                  ? `Criteria version ${app.policyVersion} on ${evaluation.today}.`
                  : 'Not evaluated yet (a draft).'}
                {outdated
                  ? ` Version ${data.currentVersion} is now in force: evaluate again to apply it.`
                  : ''}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.recommendation ? (
                <p className="rounded-md bg-muted/60 p-3 text-sm">
                  <span className="font-medium">Advice: </span>
                  {RECOMMENDATION_TEXT[data.recommendation]}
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
                    <span className="font-medium">{rule.name}</span>
                    {rule.status === 'NOT_MET' && rule.onFail !== 'NONE' ? (
                      <Pill
                        variant="outline"
                        className={
                          rule.onFail === 'DECLINE'
                            ? 'border-red-300 text-red-800'
                            : 'border-amber-300 text-amber-900'
                        }
                      >
                        {FINDING_LABELS[rule.onFail]}
                      </Pill>
                    ) : null}
                    {rule.points ? <Pill variant="secondary">+{rule.points}</Pill> : null}
                    {rule.status === 'NOT_APPLICABLE' ? (
                      <span className="text-xs text-muted-foreground">does not apply</span>
                    ) : null}
                  </summary>
                  <p className="mt-2 text-xs text-muted-foreground">{rule.message.en}</p>
                  <ul className="mt-2 space-y-1 text-xs">
                    {rule.tests.map((t, i) => (
                      <li key={i} className="flex gap-2">
                        <span className={t.passed ? 'text-emerald-600' : 'text-red-600'}>
                          {t.passed ? '✓' : '✗'}
                        </span>
                        <span className="text-muted-foreground">
                          {t.test} — <span className="text-foreground">seen: {t.actual}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
              {evaluation && Object.keys(evaluation.facts).length ? (
                <div className="rounded-md border p-3">
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Facts looked up
                  </p>
                  <ul className="space-y-1 text-sm">
                    {Object.entries(evaluation.facts).map(([key, value]) => (
                      <li key={key} className="flex justify-between gap-3">
                        <span className="text-muted-foreground">
                          {isFactKey(key) ? FACTS[key].label : key}
                        </span>
                        <span className="font-medium">
                          {typeof value === 'boolean'
                            ? value
                              ? 'Yes'
                              : 'No'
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
              <CardTitle className="text-base">Applicant</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-2 text-sm">
                <Row label="Phone (verified)">{localPhone(app.phone)}</Row>
                <Row label="Contact">{app.contactName ?? '—'}</Row>
                <Row label="E-mail">{app.email ?? '—'}</Row>
                <Row label="Branch">{app.branchName ?? '—'}</Row>
                <Row label="Started">{formatDateTime(app.createdAt)}</Row>
                <Row label="Submitted">{formatDateTime(app.submittedAt)}</Row>
                {app.decidedAt ? <Row label="Decided">{formatDateTime(app.decidedAt)}</Row> : null}
              </dl>
            </CardContent>
          </Card>

          <History
            data={data}
            canNote={actions.note}
            onNote={(message) => run({ kind: 'notes', body: { message } }, 'Note added')}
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
            data.dualControl ? 'Sent to Merchants approvals' : 'Approved: the merchant is created',
          )
        }
      />
      <RequestInfoDialog
        open={dialog === 'request-info'}
        data={data}
        busy={action.isPending}
        onClose={() => setDialog(null)}
        onSend={(body) => run({ kind: 'request-info', body }, 'The applicant was asked by SMS')}
      />
      <DeclineDialog
        open={dialog === 'decline'}
        busy={action.isPending}
        onClose={() => setDialog(null)}
        onDecline={(reason) =>
          run({ kind: 'decline', body: { reason } }, 'Declined; the applicant was told by SMS')
        }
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
): ReactNode {
  if (value === undefined || value === null || isMissing(value))
    return <span className="text-muted-foreground">Not answered</span>;
  const label = (v: string) => options.find((o) => o.value === v)?.label.en ?? v;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.map(label).join(', ');
  if (field.type === 'select') return label(String(value));
  if (typeof value === 'number')
    return `${value.toLocaleString('en-US')}${field.type === 'money' ? ' Birr' : ''}`;
  return <span className="whitespace-pre-line">{String(value)}</span>;
}

function FileLinks({ appId, files }: Readonly<{ appId: string; files: ApplicationFile[] }>) {
  if (!files.length) return <span className="text-muted-foreground">No file</span>;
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
              <CardTitle className="text-base">{section.title.en}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y">
                {shown.map((field) => (
                  <div
                    key={field.key}
                    className="grid gap-1 py-2.5 sm:grid-cols-[2fr_3fr] sm:gap-4"
                  >
                    <dt className="text-sm text-muted-foreground">
                      {field.label.en}
                      {flagged.has(field.key) ? (
                        <Pill
                          variant="outline"
                          className="ml-2 border-amber-300 text-[10px] text-amber-800"
                        >
                          asked to update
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
                        shownAnswer(field, app.answers[field.key], choices[field.key] ?? [])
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

function eventDetails(event: ApplicationEvent): string | null {
  const d = event.details;
  if (!d) return null;
  if (event.type === 'SUBMITTED' || event.type === 'RESUBMITTED')
    return `Criteria v${String(d.policyVersion)}: ${String(d.outcome)}${d.score != null ? `, ${String(d.score)} points` : ''}`;
  if (event.type === 'REEVALUATED')
    return `v${String(d.fromVersion)} → v${String(d.toVersion)}: ${String(d.previousOutcome)} → ${String(d.outcome)}`;
  if (event.type === 'APPROVED' && d.merchantName) return `Merchant “${String(d.merchantName)}”`;
  if (event.type === 'INFO_REQUESTED' && Array.isArray(d.fields) && d.fields.length)
    return `Questions: ${(d.fields as string[]).join(', ')}`;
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
  const [note, setNote] = useState('');
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">History</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="space-y-3">
          {[...data.events].reverse().map((event) => (
            <li key={event.id} className="border-l-2 pl-3 text-sm">
              <p className="font-medium">{EVENT_LABELS[event.type]}</p>
              <p className="text-xs text-muted-foreground">
                {event.actorType === 'APPLICANT'
                  ? 'Applicant'
                  : event.actorType === 'SYSTEM'
                    ? 'Automatic'
                    : (event.actorName ?? 'Staff')}{' '}
                · {formatDateTime(event.createdAt)}
              </p>
              {event.message ? <p className="mt-1 whitespace-pre-line">{event.message}</p> : null}
              {eventDetails(event) ? (
                <p className="mt-0.5 text-xs text-muted-foreground">{eventDetails(event)}</p>
              ) : null}
            </li>
          ))}
        </ol>
        {canNote ? (
          <div className="space-y-2">
            <Textarea
              rows={2}
              placeholder="Internal note (never shown to the applicant)"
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
              <MessageSquarePlus className="mr-1 h-4 w-4" /> Add note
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
            {data.dualControl
              ? 'Approve — send for a second approval'
              : 'Approve and create the merchant'}
          </DialogTitle>
          <DialogDescription>
            {data.dualControl
              ? 'The approval goes to Merchants approvals; the merchant and its user are created when a second person approves it.'
              : 'The merchant and its user are created now; the applicant gets the sign-in details by SMS.'}
          </DialogDescription>
        </DialogHeader>
        {unmet.length ? (
          <Alert variant="destructive">
            <AlertTitle>Criteria not met</AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-5">
                {unmet.map((r) => (
                  <li key={r.id}>{r.name}</li>
                ))}
              </ul>
              Say why you approve it anyway in the note.
            </AlertDescription>
          </Alert>
        ) : null}
        <div className="space-y-3">
          {branches.length ? (
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Branch</label>
              <Select value={branch} onValueChange={setBranch}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value={KEEP}>
                    As applied: {data.application.branchName ?? 'none'}
                  </SelectItem>
                  <SelectItem value={NONE}>No branch</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.value} value={b.value}>
                      {b.label.en}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Merchant status</label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={KEEP}>
                  As the settings say (
                  {data.approvalDefaults.merchantStatus === 'ACTIVE' ? 'active' : 'inactive'})
                </SelectItem>
                <SelectItem value="ACTIVE">Active</SelectItem>
                <SelectItem value="INACTIVE">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">
            Pay later (BNPL) on
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              {bnpl == null ? 'as the settings say' : null}
              <Switch
                checked={bnpl ?? data.approvalDefaults.bnplEnabled}
                onCheckedChange={setBnpl}
              />
            </span>
          </label>
          <Textarea
            rows={3}
            placeholder="Note (optional; shown to the checker and on the history)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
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
            {data.dualControl ? 'Send for approval' : 'Approve'}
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
  const [message, setMessage] = useState('');
  const [fields, setFields] = useState<string[]>([]);
  const questions = orderedFields(data.form).filter((f) => f.enabled);
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ask for information</DialogTitle>
          <DialogDescription>
            The applicant gets your message by SMS and on the application page, updates the
            application and submits it again; it is then evaluated again.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          rows={4}
          placeholder="What should the applicant change or add?"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
        <div className="space-y-1.5">
          <p className="text-sm font-medium">Questions to update (marked for the applicant)</p>
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-2">
            {questions.map((q) => (
              <label key={q.key} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={fields.includes(q.key)}
                  onCheckedChange={(on) =>
                    setFields(on ? [...fields, q.key] : fields.filter((k) => k !== q.key))
                  }
                />
                {q.label.en}
              </label>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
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
            Send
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
  const [reason, setReason] = useState('');
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Decline the application</DialogTitle>
          <DialogDescription>
            The applicant reads your reason on the application page and is told by SMS. They may
            apply again after the waiting period of the settings.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          rows={4}
          placeholder="Reason, written for the applicant"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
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
            Decline
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
