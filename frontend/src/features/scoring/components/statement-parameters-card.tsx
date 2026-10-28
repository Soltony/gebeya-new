'use client';

/* Moved from Loan/src/components/admin/statement-parameters-card.tsx (Credit_scoring branch); imports adapted to AppCore, texts in the `scoring` messages. */
import React, { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import { Badge } from '@/shared/shadcn/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/shadcn/alert-dialog';
import { Edit, Loader2, PlusCircle, Trash2 } from 'lucide-react';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { usePermissions } from '@/shared/gebeya/hooks/use-permissions';
import { postPendingChange } from '@/shared/gebeya/lib/fetch-utils';
import { bffFetch } from '@/infrastructure/api/bff-fetch';

type Direction = 'IN' | 'OUT' | 'BOTH';
type Measure = 'COUNT_PER_MONTH' | 'AMOUNT_PER_MONTH' | 'MONTHS_WITH_ANY' | 'SHARE_OF_INCOME';

const DIRECTIONS: Direction[] = ['IN', 'OUT', 'BOTH'];
const MEASURES: Measure[] = [
  'COUNT_PER_MONTH',
  'AMOUNT_PER_MONTH',
  'MONTHS_WITH_ANY',
  'SHARE_OF_INCOME',
];

type StatementParameter = {
  id: string;
  field: string;
  name: string;
  direction: Direction;
  matchWords: string;
  excludeWords: string | null;
  measure: Measure;
  minAmount: number | null;
};

type PendingItem = {
  id: string;
  entityId: string | null;
  changeType: 'CREATE' | 'UPDATE' | 'DELETE';
  createdAt: string;
  proposed: Partial<StatementParameter> | null;
};

type Preview = {
  field: string;
  value: number | null;
  months: string[];
  matchedCount: number;
  sample: {
    date: string | null;
    direction: 'IN' | 'OUT';
    amount: number;
    description: string | null;
    narrative: string | null;
  }[];
};

/** The field name scoring uses for a parameter name (the backend's statement-utils fieldFromName). */
function fieldFromName(name: string): string {
  return String(name ?? '')
    .replace(/[^a-zA-Z0-9]+(.)?/g, (_m, chr: string | undefined) => (chr ? chr.toUpperCase() : ''))
    .replace(/^./, (m) => m.toLowerCase());
}

/** The definition fields sent for approval (what the approver sees). */
function toPayload(p: Omit<StatementParameter, 'id'>) {
  return {
    name: p.name,
    field: p.field,
    direction: p.direction,
    matchWords: p.matchWords,
    excludeWords: p.excludeWords || null,
    measure: p.measure,
    minAmount: p.minAmount,
  };
}

/**
 * Statement parameters: statement figures defined here instead of in code (see
 * backend borrowers/domain/statement-parameters.ts). Shared by all providers; changes need approval.
 */
export function StatementParametersCard({ months = 6 }: { months?: number }) {
  const t = useTranslations('scoring.statementParameters');
  const { toast } = useToast();
  const { canModule } = usePermissions();
  const canCreate = canModule('scoring-engine', 'create');
  const canUpdate = canModule('scoring-engine', 'update');
  const canDelete = canModule('scoring-engine', 'delete');

  const [parameters, setParameters] = useState<StatementParameter[]>([]);
  const [pending, setPending] = useState<PendingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<StatementParameter | 'new' | null>(null);
  const [removing, setRemoving] = useState<StatementParameter | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await bffFetch('/api/settings/statement-parameters');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || t('loadError'));
      setParameters(data.parameters);
      setPending(data.pending);
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [toast, t]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRemove = async () => {
    if (!removing) return;
    try {
      await postPendingChange(
        {
          entityType: 'StatementParameter',
          entityId: removing.id,
          changeType: 'DELETE',
          payload: JSON.stringify({ original: toPayload(removing) }),
        },
        t('removeError'),
      );
      toast({ title: t('sent'), description: t('removalSent', { name: removing.name }) });
      load();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setRemoving(null);
    }
  };

  const pendingFor = (id: string) => pending.find((p) => p.entityId === id);
  const pendingCreates = pending.filter((p) => p.changeType === 'CREATE');

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('description', { months })}</CardDescription>
        </div>
        {canCreate && (
          <Button onClick={() => setEditing('new')}>
            <PlusCircle className="mr-2 h-4 w-4" /> {t('add')}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex h-24 items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : parameters.length === 0 && pendingCreates.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <div className="overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('name')}</TableHead>
                  <TableHead>{t('counts')}</TableHead>
                  <TableHead>{t('measure')}</TableHead>
                  <TableHead>{t('status')}</TableHead>
                  <TableHead className="text-right">{t('actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {parameters.map((p) => {
                  const change = pendingFor(p.id);
                  return (
                    <TableRow key={p.id}>
                      <TableCell>
                        <div className="font-medium">{p.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">{p.field}</div>
                      </TableCell>
                      <TableCell className="text-sm">
                        <div>
                          {t('containing', {
                            direction: t(`directions.${p.direction}`),
                            words: p.matchWords,
                          })}
                        </div>
                        {p.excludeWords && (
                          <div className="text-muted-foreground">
                            {t('butNot', { words: p.excludeWords })}
                          </div>
                        )}
                        {p.minAmount != null && (
                          <div className="text-muted-foreground">
                            {t('fromAmount', { amount: p.minAmount.toLocaleString() })}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">
                        {t(`measures.${p.measure}`, { months })}
                      </TableCell>
                      <TableCell>
                        {change ? (
                          <Badge variant="outline">
                            {change.changeType === 'DELETE'
                              ? t('removalPending')
                              : t('changePending')}
                          </Badge>
                        ) : (
                          <Badge variant="secondary">{t('active')}</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="icon"
                          title={t('viewEdit')}
                          aria-label={t('viewEdit')}
                          onClick={() => setEditing(p)}
                          disabled={!!change}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        {canDelete && (
                          <Button
                            variant="ghost"
                            size="icon"
                            title={t('remove')}
                            aria-label={t('remove')}
                            onClick={() => setRemoving(p)}
                            disabled={!!change}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
                {pendingCreates.map((c) => (
                  <TableRow key={c.id} className="opacity-70">
                    <TableCell>
                      <div className="font-medium">{c.proposed?.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">
                        {c.proposed?.field}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">
                      {t('containing', {
                        direction: c.proposed?.direction
                          ? t(`directions.${c.proposed.direction}`)
                          : '',
                        words: c.proposed?.matchWords ?? '',
                      })}
                    </TableCell>
                    <TableCell className="text-sm">
                      {c.proposed?.measure ? t(`measures.${c.proposed.measure}`, { months }) : ''}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{t('newPending')}</Badge>
                    </TableCell>
                    <TableCell />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      {editing && (
        <StatementParameterDialog
          months={months}
          parameter={editing === 'new' ? null : editing}
          readOnly={editing === 'new' ? !canCreate : !canUpdate}
          onClose={() => setEditing(null)}
          onSubmitted={() => {
            setEditing(null);
            load();
          }}
        />
      )}

      <AlertDialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('removeTitle', { name: removing?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('removeBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleRemove}>{t('send')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function StatementParameterDialog({
  parameter,
  months,
  readOnly,
  onClose,
  onSubmitted,
}: {
  parameter: StatementParameter | null;
  months: number;
  readOnly: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const t = useTranslations('scoring.statementParameters');
  const locale = useLocale();
  const { toast } = useToast();
  const [name, setName] = useState(parameter?.name ?? '');
  const [direction, setDirection] = useState<Direction>(parameter?.direction ?? 'OUT');
  const [matchWords, setMatchWords] = useState(parameter?.matchWords ?? '');
  const [excludeWords, setExcludeWords] = useState(parameter?.excludeWords ?? '');
  const [measure, setMeasure] = useState<Measure>(parameter?.measure ?? 'COUNT_PER_MONTH');
  const [minAmount, setMinAmount] = useState(
    parameter?.minAmount != null ? String(parameter.minAmount) : '',
  );
  const [saving, setSaving] = useState(false);

  const [accountNumber, setAccountNumber] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // A new parameter's field follows its name; an existing one keeps its field (rules refer to it).
  const field = parameter?.field ?? fieldFromName(name);
  const definition = () => ({
    name: name.trim(),
    field,
    direction,
    matchWords,
    excludeWords: excludeWords.trim() || null,
    measure,
    minAmount: minAmount.trim() === '' ? null : Number(minAmount),
  });

  const monthLabel = (key: string) =>
    new Date(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, 1).toLocaleDateString(locale, {
      month: 'short',
      year: 'numeric',
    });

  const formatValue = (value: number | null) => {
    if (value == null) return t('values.noIncome');
    switch (measure) {
      case 'COUNT_PER_MONTH':
        return t('values.countPerMonth', { value: value.toFixed(2) });
      case 'AMOUNT_PER_MONTH':
        return t('values.amountPerMonth', {
          value: value.toLocaleString('en-US', { maximumFractionDigits: 2 }),
        });
      case 'MONTHS_WITH_ANY':
        return t('values.monthsWithAny', { value, months });
      default:
        return t('values.shareOfIncome', { value: value.toFixed(1) });
    }
  };

  // An earlier preview no longer matches the form once anything changes.
  useEffect(() => {
    setPreview(null);
    setPreviewError(null);
  }, [name, direction, matchWords, excludeWords, measure, minAmount]);

  const runPreview = async () => {
    setPreviewing(true);
    setPreview(null);
    setPreviewError(null);
    try {
      const res = await bffFetch('/api/settings/statement-parameters/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ definition: definition(), accountNumber: accountNumber.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || t('previewError'));
      setPreview(data);
    } catch (e: any) {
      setPreviewError(e.message);
    } finally {
      setPreviewing(false);
    }
  };

  const submit = async () => {
    setSaving(true);
    try {
      const def = definition();
      await postPendingChange(
        parameter
          ? {
              entityType: 'StatementParameter',
              entityId: parameter.id,
              changeType: 'UPDATE',
              payload: JSON.stringify({ original: toPayload(parameter), updated: toPayload(def) }),
            }
          : {
              entityType: 'StatementParameter',
              changeType: 'CREATE',
              payload: JSON.stringify({ created: toPayload(def) }),
            },
        t('submitError'),
      );
      toast({ title: t('sent'), description: t('sentBody', { name: def.name }) });
      onSubmitted();
    } catch (e: any) {
      toast({ title: t('notSent'), description: e.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{parameter ? parameter.name : t('addTitle')}</DialogTitle>
          <DialogDescription>{t('dialogDescription')}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="sp-name">{t('nameLabel')}</Label>
            <Input
              id="sp-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={readOnly}
              placeholder={t('namePlaceholder')}
            />
            <p className="text-xs text-muted-foreground">
              {t('usedInRules', { field: field || '...' })}
              {parameter ? ` ${t('fieldKept')}` : ''}
            </p>
          </div>

          <div className="space-y-2">
            <Label>{t('whichMoney')}</Label>
            <Select
              value={direction}
              onValueChange={(v) => setDirection(v as Direction)}
              disabled={readOnly}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DIRECTIONS.map((d) => (
                  <SelectItem key={d} value={d}>
                    {t(`directions.${d}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>{t('measureLabel')}</Label>
            <Select
              value={measure}
              onValueChange={(v) => setMeasure(v as Measure)}
              disabled={readOnly}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MEASURES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {t(`measures.${m}`, { months })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="sp-match">{t('wordsToMatch')}</Label>
            <Input
              id="sp-match"
              value={matchWords}
              onChange={(e) => setMatchWords(e.target.value)}
              disabled={readOnly}
              placeholder="telebirr, tele birr"
            />
            <p className="text-xs text-muted-foreground">{t('wordsHint')}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="sp-exclude">{t('wordsToLeaveOut')}</Label>
            <Input
              id="sp-exclude"
              value={excludeWords}
              onChange={(e) => setExcludeWords(e.target.value)}
              disabled={readOnly}
              placeholder="refund"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="sp-min">{t('minAmount')}</Label>
            <Input
              id="sp-min"
              type="number"
              min={0}
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              disabled={readOnly}
              placeholder="50"
            />
          </div>
        </div>

        {!readOnly && (
          <div className="mt-2 space-y-3 rounded-md border p-4">
            <div>
              <p className="font-medium">{t('tryIt')}</p>
              <p className="text-xs text-muted-foreground">{t('tryItHint')}</p>
            </div>
            <div className="flex gap-2">
              <Input
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder={t('accountNumber')}
                className="max-w-xs"
              />
              <Button
                variant="outline"
                onClick={runPreview}
                disabled={previewing || !accountNumber.trim() || !name.trim() || !matchWords.trim()}
              >
                {previewing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {t('calculate')}
              </Button>
            </div>
            {previewError && <p className="text-sm text-destructive">{previewError}</p>}
            {preview && (
              <div className="space-y-2">
                <p className="text-sm">
                  <span className="text-lg font-semibold">{formatValue(preview.value)}</span>
                  <span className="text-muted-foreground">
                    {' · '}
                    {t('previewSummary', {
                      count: preview.matchedCount,
                      from: monthLabel(preview.months[0]!),
                      to: monthLabel(preview.months[preview.months.length - 1]!),
                    })}
                  </span>
                </p>
                {preview.sample.length > 0 && (
                  <div className="max-h-64 overflow-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t('date')}</TableHead>
                          <TableHead>{t('inOut')}</TableHead>
                          <TableHead className="text-right">{t('amount')}</TableHead>
                          <TableHead>{t('descriptionCol')}</TableHead>
                          <TableHead>{t('narrative')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {preview.sample.map((s, i) => (
                          <TableRow key={i}>
                            <TableCell className="whitespace-nowrap">{s.date}</TableCell>
                            <TableCell>{s.direction === 'IN' ? t('in') : t('out')}</TableCell>
                            <TableCell className="text-right">
                              {s.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell>{s.description}</TableCell>
                            <TableCell>{s.narrative}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    {preview.matchedCount > preview.sample.length && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t('showingLatest', { count: preview.sample.length })}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {readOnly ? t('close') : t('cancel')}
          </Button>
          {!readOnly && (
            <Button onClick={submit} disabled={saving || !name.trim() || !matchWords.trim()}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {t('send')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
