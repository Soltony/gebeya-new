'use client';

import { AlertTriangle, Clock, ExternalLink, Loader2, Send, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { usePermissions } from '@/features/auth/components/permissions-provider';
import { Alert, AlertDescription, AlertTitle } from '@/shared/shadcn/alert';
import { Button } from '@/shared/shadcn/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { Textarea } from '@/shared/shadcn/textarea';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { usePolicy, useSubmitPolicy } from '../../hooks/use-onboarding-admin';
import { businessDay } from '../../lib/engine';
import { refusalOf } from '../../lib/form-helpers';
import {
  FACT_KEYS,
  FACTS,
  parsePolicy,
  type Facts,
  type RegistrationPolicy,
} from '../../lib/policy';
import { policyDiff } from '../../lib/policy-diff';
import type { PolicyState } from '../../types';
import { FormEditor } from './form-editor';
import { HistoryPanel } from './history-panel';
import { PolicyDiffList } from './policy-diff-list';
import { RulesEditor } from './rules-editor';
import { SettingsEditor } from './settings-editor';
import { formatDateTime, Pill } from './shared';
import { TestPanel, type TestCase } from './test-panel';

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Marketplace › Registration criteria: the form, criteria and decisions of self-registration. */
export function RegistrationPage() {
  const { can } = usePermissions();
  const policy = usePolicy();

  if (policy.isLoading)
    return (
      <div className="flex flex-1 items-center justify-center p-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  if (!policy.data)
    return (
      <div className="flex-1 space-y-3 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">Merchant registration</h2>
        <p className="text-muted-foreground">The registration settings could not be loaded.</p>
        <Button variant="outline" onClick={() => void policy.refetch()}>
          Try again
        </Button>
      </div>
    );
  return <Builder state={policy.data} canEdit={can('merchant-registration:update')} />;
}

const noFacts = (): Facts =>
  Object.fromEntries(
    FACT_KEYS.map((key) => [key, FACTS[key].kind === 'boolean' ? false : 0]),
  ) as Facts;

function Builder({ state, canEdit }: Readonly<{ state: PolicyState; canEdit: boolean }>) {
  const { toast } = useToast();
  const published = state.current.policy;
  const publishedJson = JSON.stringify(published);
  const [draft, setDraft] = useState<RegistrationPolicy>(() => clone(published));
  const [basis, setBasis] = useState(publishedJson);
  const [restoredFrom, setRestoredFrom] = useState<number | null>(null);
  const [tab, setTab] = useState('form');
  const [submitting, setSubmitting] = useState(false);
  const [note, setNote] = useState('');
  const [serverProblems, setServerProblems] = useState<string[]>([]);
  const [test, setTest] = useState<TestCase>(() => ({
    answers: {},
    facts: noFacts(),
    today: businessDay(),
  }));
  const submit = useSubmitPolicy();

  const dirty = JSON.stringify(draft) !== publishedJson;
  // A newly published version (a change approved meanwhile) replaces an untouched draft.
  useEffect(() => {
    if (publishedJson === basis) return;
    setBasis(publishedJson);
    if (JSON.stringify(draft) === basis) setDraft(clone(published));
  }, [publishedJson, basis, draft, published]);

  const problems = useMemo(() => {
    const parsed = parsePolicy(draft);
    return parsed.ok ? [] : parsed.problems;
  }, [draft]);
  const changes = useMemo(() => policyDiff(published, draft), [published, draft]);
  const readOnly = !canEdit || !!state.pending;
  const publishedKeys = useMemo(() => new Set(published.fields.map((f) => f.key)), [published]);

  const send = () => {
    setServerProblems([]);
    submit.mutate(
      { config: draft, note: note.trim() },
      {
        onSuccess: () => {
          setSubmitting(false);
          setNote('');
          toast({
            title: 'Submitted for approval',
            description:
              'The change takes effect once a second person approves it in Merchants approvals.',
          });
        },
        onError: (error) => {
          const refusal = refusalOf(error);
          setServerProblems(
            refusal?.problems ?? [
              error instanceof Error ? error.message : 'The change was refused.',
            ],
          );
        },
      },
    );
  };

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Merchant registration</h2>
          <p className="max-w-3xl text-muted-foreground">
            The form merchants fill in on “Sell on Gebeya”, the criteria their applications are
            checked against, and what happens next. Changes take effect once a second person
            approves them.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/store/sell" target="_blank" rel="noreferrer">
            <ExternalLink className="mr-1 h-4 w-4" /> Open the page
          </Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Pill
          variant="outline"
          className={
            published.open
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
              : 'border-stone-300 bg-stone-50 text-stone-700'
          }
        >
          Applications {published.open ? 'open' : 'closed'}
        </Pill>
        <span className="text-muted-foreground">
          {state.current.version
            ? `Version ${state.current.version}, published ${formatDateTime(state.current.publishedAt)}`
            : 'Built-in template: nothing published yet'}
        </span>
      </div>

      {!canEdit ? (
        <Alert>
          <AlertDescription>
            You can look at the settings; changing them needs the Update flag of “Merchant
            registration”.
          </AlertDescription>
        </Alert>
      ) : null}

      {state.pending ? (
        <Alert className="border-violet-300 bg-violet-50">
          <Clock className="h-4 w-4" />
          <AlertTitle>A change is waiting for approval</AlertTitle>
          <AlertDescription className="space-y-1">
            <p>
              Made by {state.pending.makerName ?? 'someone'} on{' '}
              {formatDateTime(state.pending.createdAt)}
              {state.pending.note ? `: “${state.pending.note}”` : ''}. The settings can be changed
              again once it is decided.
            </p>
            <Link
              href={`/admin/merchants-approvals/${state.pending.id}`}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              See it in Merchants approvals
            </Link>
          </AlertDescription>
        </Alert>
      ) : null}

      {dirty && !readOnly ? (
        <div className="sticky top-16 z-10 flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm shadow-sm">
          <AlertTriangle className="h-4 w-4 text-amber-700" />
          <span className="font-medium text-amber-900">
            {changes.length} change{changes.length === 1 ? '' : 's'} not submitted
            {restoredFrom ? ` (started from version ${restoredFrom})` : ''}
          </span>
          {problems.length ? (
            <span className="text-destructive">
              · {problems.length} problem{problems.length === 1 ? '' : 's'} to fix first
            </span>
          ) : null}
          <div className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setDraft(clone(published));
                setRestoredFrom(null);
              }}
            >
              <Undo2 className="mr-1 h-4 w-4" /> Discard
            </Button>
            <Button size="sm" disabled={problems.length > 0} onClick={() => setSubmitting(true)}>
              <Send className="mr-1 h-4 w-4" /> Submit for approval
            </Button>
          </div>
          {problems.length ? (
            <ul className="w-full list-disc space-y-0.5 pl-6 text-destructive">
              {problems.slice(0, 8).map((p, i) => (
                <li key={i}>{p}</li>
              ))}
              {problems.length > 8 ? <li>… and {problems.length - 8} more</li> : null}
            </ul>
          ) : null}
        </div>
      ) : null}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="form">Form</TabsTrigger>
          <TabsTrigger value="criteria">Criteria</TabsTrigger>
          <TabsTrigger value="decisions">Decisions &amp; approval</TabsTrigger>
          <TabsTrigger value="test">Test</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
        <TabsContent value="form" className="pt-4">
          <FormEditor
            policy={draft}
            publishedKeys={publishedKeys}
            options={state.options}
            readOnly={readOnly}
            onChange={setDraft}
          />
        </TabsContent>
        <TabsContent value="criteria" className="pt-4">
          <RulesEditor
            policy={draft}
            options={state.options}
            readOnly={readOnly}
            onChange={setDraft}
          />
        </TabsContent>
        <TabsContent value="decisions" className="pt-4">
          <SettingsEditor
            policy={draft}
            options={state.options}
            readOnly={readOnly}
            onChange={setDraft}
          />
        </TabsContent>
        <TabsContent value="test" className="pt-4">
          <TestPanel policy={draft} options={state.options} test={test} onChange={setTest} />
        </TabsContent>
        <TabsContent value="history" className="pt-4">
          <HistoryPanel
            current={published}
            readOnly={readOnly}
            onRestore={(policy, version) => {
              setDraft(clone(policy));
              setRestoredFrom(version);
              setTab('form');
            }}
          />
        </TabsContent>
      </Tabs>

      <Dialog
        open={submitting}
        onOpenChange={(open) => (submit.isPending ? undefined : setSubmitting(open))}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Submit for approval</DialogTitle>
            <DialogDescription>
              A second person approves it in Merchants approvals; it then applies to every
              application submitted afterwards.
            </DialogDescription>
          </DialogHeader>
          <PolicyDiffList changes={changes} />
          <div className="space-y-1.5">
            <label htmlFor="policy-note" className="text-sm font-medium">
              What changes, and why (for the checker and the history)
            </label>
            <Textarea
              id="policy-note"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {serverProblems.length ? (
            <Alert variant="destructive">
              <AlertTitle>Not submitted</AlertTitle>
              <AlertDescription>
                <ul className="list-disc space-y-0.5 pl-5">
                  {serverProblems.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={submit.isPending}
              onClick={() => setSubmitting(false)}
            >
              Cancel
            </Button>
            <Button disabled={submit.isPending} onClick={send}>
              {submit.isPending ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-1 h-4 w-4" />
              )}
              Submit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
