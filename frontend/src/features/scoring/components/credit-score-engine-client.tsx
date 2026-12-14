'use client';

/* Moved from gebeya/src/components/admin/credit-score-engine-client.tsx; imports adapted to AppCore.
   Since: tabs; maker–checker for upload removal; pending changes shown; version history without
   deletion; previews through the backend evaluator (score-simulator.tsx). */
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import ExcelJS from 'exceljs';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/shared/shadcn/accordion';
import {
  PlusCircle,
  Trash2,
  Save,
  Loader2 as Loader,
  Upload,
  Edit,
  FileClock,
  ChevronRight,
  ChevronLeft,
  Clock,
  Eye,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';
import type {
  Rule,
  ScoringParameter,
  DataProvisioningConfig,
  DataColumn,
  DataProvisioningUpload,
} from '@/shared/gebeya/lib/types';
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
  DialogDescription,
} from '@/shared/shadcn/dialog';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { postPendingChange } from '@/shared/gebeya/lib/fetch-utils';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SelectGroup,
  SelectLabel,
} from '@/shared/shadcn/select';
import { Checkbox } from '@/shared/shadcn/checkbox';
import type { LoanProduct, LoanProvider } from '@/shared/gebeya/lib/types';
import { format } from 'date-fns';
import { produce } from 'immer';
import { cn } from '@/shared/gebeya/lib/utils';
import { Separator } from '@/shared/shadcn/separator';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Badge } from '@/shared/shadcn/badge';
import { Textarea } from '@/shared/shadcn/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { usePermissions } from '@/shared/gebeya/hooks/use-permissions';
import { StatementParametersCard } from './statement-parameters-card';
import { DataFetchSettingsCard } from './data-fetch-settings-card';
import { StatementFiguresCard } from './statement-figures-card';
import { ScoreSimulator } from './score-simulator';
import { CreditDecisionsCard } from './credit-decisions-card';
import {
  conditionLabel,
  conditionsFor,
  describeRule,
  draftProblems,
  joinRange,
  maxPossibleScore,
  splitRange,
  tierWarnings,
  type ScoringField,
} from './scoring-fields';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { fileNameProblem } from '@/shared/lib/file-names';
import { formatDate } from '@/shared/lib/format';

export interface ScoringHistoryItem {
  id: string;
  savedAt: Date | string;
  /** 1 for the first configuration saved for the provider. */
  version: number;
  parameters: ScoringParameter[];
  appliedProducts: { productId: string; product: { name: string } }[];
  /** Products this version is in effect for (their latest assignment). */
  activeProducts: string[];
  submittedBy: string | null;
  approvedBy: string | null;
}

interface PendingScoringChange {
  id: string;
  createdAt: string;
  submittedBy: string;
}

/** The rules as they score (ids and stored field names aside), to tell edited from saved. */
const rulesKey = (parameters: ScoringParameter[]) =>
  JSON.stringify(
    parameters.map((p) => ({
      name: p.name,
      weight: Number(p.weight),
      rules: (p.rules || []).map((r) => ({
        condition: r.condition,
        value: r.condition === 'missing' ? '' : String(r.value),
        score: Number(r.score),
      })),
    })),
  );

const byProvider = (parameters: ScoringParameter[]) =>
  parameters.reduce<Record<string, ScoringParameter[]>>((acc, p) => {
    (acc[p.providerId] ||= []).push(p);
    return acc;
  }, {});

const RuleRow = ({
  rule,
  onUpdate,
  onRemove,
  color,
  maxScore,
  field,
  readOnly,
}: {
  rule: Rule;
  onUpdate: (updatedRule: Rule) => void;
  onRemove: () => void;
  color?: string;
  maxScore: number;
  field?: ScoringField;
  readOnly?: boolean;
}) => {
  const t = useTranslations('scoring');
  const [min, max] = useMemo(() => splitRange(rule.value || ''), [rule.value]);
  const inputType = field?.type === 'date' ? 'date' : 'text';

  const handleRangeChange = (part: 'min' | 'max') => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    onUpdate({
      ...rule,
      value: joinRange(part === 'min' ? value : min, part === 'max' ? value : max),
    });
  };

  const isScoreInvalid = maxScore !== undefined && rule.score > maxScore;

  const renderValueInput = () => {
    if (rule.condition === 'missing') {
      return <p className="flex-1 px-3 text-sm text-muted-foreground">{t('rule.missingHint')}</p>;
    }

    if (field?.type === 'select') {
      return (
        <Select value={rule.value || ''} onValueChange={(value) => onUpdate({ ...rule, value })}>
          <SelectTrigger
            className="flex-1 shadow-sm focus-visible:ring-2 focus-visible:ring-(--ring-color)"
            style={{ '--ring-color': color } as React.CSSProperties}
            disabled={!!readOnly}
          >
            <SelectValue placeholder={t('rule.selectValue')} />
          </SelectTrigger>
          <SelectContent>
            {(field.options as string[] | undefined)?.map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }

    if (rule.condition === 'between') {
      return (
        <div className="flex items-center gap-2 flex-1">
          <Input
            type={inputType}
            placeholder={t('rule.min')}
            value={min}
            onChange={handleRangeChange('min')}
            className={cn(
              'shadow-sm focus-visible:ring-2 focus-visible:ring-(--ring-color)',
              !min.trim() && 'border-destructive',
            )}
            disabled={!!readOnly}
          />
          <span>{t('rule.and')}</span>
          <Input
            type={inputType}
            placeholder={t('rule.max')}
            value={max}
            onChange={handleRangeChange('max')}
            className={cn(
              'shadow-sm focus-visible:ring-2 focus-visible:ring-(--ring-color)',
              !max.trim() && 'border-destructive',
            )}
            disabled={!!readOnly}
          />
        </div>
      );
    }

    return (
      <Input
        type={inputType}
        placeholder={
          field?.type === 'date' ? t('rule.datePlaceholder') : t('rule.valuePlaceholder')
        }
        value={rule.value || ''}
        onChange={(e) => onUpdate({ ...rule, value: e.target.value })}
        className={cn(
          'flex-1 shadow-sm focus-visible:ring-2 focus-visible:ring-(--ring-color)',
          !rule.value.trim() && 'border-destructive',
        )}
        disabled={!!readOnly}
      />
    );
  };

  return (
    <div
      className="flex flex-col gap-2 p-2 bg-muted/50 rounded-md"
      style={{ '--ring-color': color } as React.CSSProperties}
    >
      <div className="flex items-center gap-2">
        <Select
          value={rule.condition}
          onValueChange={(value) =>
            onUpdate({ ...rule, condition: value, value: value === 'missing' ? '' : rule.value })
          }
        >
          <SelectTrigger
            className="w-[170px] shadow-sm focus:ring-2 focus:ring-(--ring-color)"
            disabled={!!readOnly}
          >
            <SelectValue placeholder={t('rule.condition')} />
          </SelectTrigger>
          <SelectContent>
            {conditionsFor(field).map((condition) => (
              <SelectItem key={condition} value={condition}>
                {conditionLabel(t, condition)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {renderValueInput()}

        <Input
          type="number"
          placeholder={t('rule.score')}
          value={rule.score}
          onChange={(e) => onUpdate({ ...rule, score: parseInt(e.target.value) || 0 })}
          className={cn(
            'w-[100px] shadow-sm focus-visible:ring-2 focus-visible:ring-(--ring-color)',
            isScoreInvalid && 'border-destructive',
          )}
          disabled={!!readOnly}
          aria-label={t('rule.score')}
        />
        <Button
          variant="ghost"
          size="icon"
          onClick={onRemove}
          className="hover:bg-destructive hover:text-destructive-foreground"
          disabled={!!readOnly}
          aria-label={t('rule.removeRule')}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      {isScoreInvalid && (
        <p className="text-xs text-destructive px-1">
          {t('rule.scoreTooHigh', { weight: maxScore })}
        </p>
      )}
    </div>
  );
};

interface CreditScoreEngineClientProps {
  initialProviders: LoanProvider[];
  initialScoringParameters: ScoringParameter[];
}

export function CreditScoreEngineClient({
  initialProviders,
  initialScoringParameters,
}: CreditScoreEngineClientProps) {
  const locale = useLocale();
  const t = useTranslations('scoring');
  const [providers] = useState(initialProviders);
  const [selectedProviderId, setSelectedProviderId] = useState<string>('');
  const [tab, setTab] = useState('scorecard');

  // Rules being edited, for every provider (switching provider keeps the edits).
  const [allParameters, setAllParameters] = useState<ScoringParameter[]>(initialScoringParameters);
  // The rules last approved, per provider: what an edit is compared with and sent as `original`.
  const [baseline, setBaseline] = useState<Record<string, ScoringParameter[]>>(() =>
    byProvider(initialScoringParameters),
  );
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;
  const [pending, setPending] = useState<PendingScoringChange | null>(null);
  const [allDataConfigs, setAllDataConfigs] = useState<DataProvisioningConfig[]>(
    initialProviders.flatMap((p) => p.dataProvisioningConfigs || []),
  );
  const [openParams, setOpenParams] = useState<string[]>(() =>
    initialScoringParameters.map((p) => p.id),
  );

  const [customParams, setCustomParams] = useState<ScoringField[]>([]);
  const [statementMonths, setStatementMonths] = useState(6);
  const [isSaving, setIsSaving] = useState(false);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [scoringHistory, setScoringHistory] = useState<ScoringHistoryItem[]>([]);
  const [isApplyDialogOpen, setIsApplyDialogOpen] = useState(false);
  const [selectedProducts, setSelectedProducts] = useState<Record<string, boolean>>({});
  const [restoringHistoryItem, setRestoringHistoryItem] = useState<ScoringHistoryItem | null>(null);
  const [viewingHistoryItem, setViewingHistoryItem] = useState<ScoringHistoryItem | null>(null);
  const [showProblems, setShowProblems] = useState(false);

  const { toast } = useToast();
  const { entityActions } = usePermissions();
  const scoringActions = entityActions('ScoringRules');
  const canEditScoring = scoringActions.create || scoringActions.update;
  const scoringReadOnly = !canEditScoring;

  const fetchCustomParams = useCallback(
    async (providerId: string) => {
      try {
        const response = await bffFetch(`/api/settings/custom-parameters?providerId=${providerId}`);
        if (!response.ok) throw new Error('Failed to fetch custom parameters');
        const data = await response.json();
        setCustomParams(data);
      } catch (error) {
        toast({
          title: t('page.error'),
          description: t('page.fetchParamsError'),
          variant: 'destructive',
        });
      }
    },
    [toast, t],
  );

  /** The approved rules and the change awaiting approval; unedited rules are refreshed. */
  const fetchStatus = useCallback(async (providerId: string) => {
    const response = await bffFetch(`/api/scoring-status?providerId=${providerId}`);
    if (!response.ok) throw new Error('Failed to fetch the scoring status');
    const status = (await response.json()) as {
      parameters: ScoringParameter[];
      pending: PendingScoringChange | null;
    };
    const previous = baselineRef.current[providerId] ?? [];
    setAllParameters((prevAll) => {
      const current = prevAll.filter((p) => p.providerId === providerId);
      if (rulesKey(current) !== rulesKey(previous)) return prevAll;
      return [...prevAll.filter((p) => p.providerId !== providerId), ...status.parameters];
    });
    setBaseline((prev) => ({ ...prev, [providerId]: status.parameters }));
    setOpenParams((prev) => Array.from(new Set([...prev, ...status.parameters.map((p) => p.id)])));
    setPending(status.pending);
  }, []);

  const fetchProviderData = useCallback(async () => {
    if (!selectedProviderId) return;
    setIsHistoryLoading(true);
    try {
      await fetchCustomParams(selectedProviderId);
      const [historyResponse, configsResponse] = await Promise.all([
        bffFetch(`/api/scoring-history?providerId=${selectedProviderId}`),
        bffFetch(`/api/settings/data-provisioning?providerId=${selectedProviderId}`),
        fetchStatus(selectedProviderId),
      ]);

      if (!historyResponse.ok) throw new Error('Failed to fetch scoring history');
      const historyData = await historyResponse.json();
      setScoringHistory(historyData);

      if (!configsResponse.ok) throw new Error('Failed to fetch data configs');
      const configsData = await configsResponse.json();
      setAllDataConfigs((prev) => [
        ...prev.filter((c) => c.providerId !== selectedProviderId),
        ...configsData,
      ]);
    } catch (error) {
      toast({
        title: t('page.error'),
        description: t('page.fetchDataError'),
        variant: 'destructive',
      });
    } finally {
      setIsHistoryLoading(false);
    }
  }, [selectedProviderId, fetchCustomParams, fetchStatus, toast, t]);

  useEffect(() => {
    if (providers.length > 0 && !selectedProviderId) {
      setSelectedProviderId(providers[0]!.id);
    }
  }, [providers, selectedProviderId]);

  useEffect(() => {
    fetchProviderData();
  }, [selectedProviderId, fetchProviderData]);

  const themeColor = useMemo(
    () => providers.find((p) => p.id === selectedProviderId)?.colorHex || '#fdb913',
    [providers, selectedProviderId],
  );

  // Memoized filters for the currently selected provider
  const currentParameters = useMemo(
    () => allParameters.filter((p) => p.providerId === selectedProviderId),
    [allParameters, selectedProviderId],
  );
  const currentDataConfigs = useMemo(
    () => allDataConfigs.filter((c) => c.providerId === selectedProviderId),
    [allDataConfigs, selectedProviderId],
  );

  const isDirty = rulesKey(currentParameters) !== rulesKey(baseline[selectedProviderId] ?? []);
  const anyDirty = useMemo(() => {
    const edited = byProvider(allParameters);
    const ids = new Set([...Object.keys(edited), ...Object.keys(baseline)]);
    return [...ids].some((id) => rulesKey(edited[id] ?? []) !== rulesKey(baseline[id] ?? []));
  }, [allParameters, baseline]);

  // Edits live in this page only: warn before leaving with unsaved changes.
  useEffect(() => {
    if (!anyDirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [anyDirty]);

  const problems = useMemo(
    () => draftProblems(t, currentParameters, customParams),
    [t, currentParameters, customParams],
  );
  const maxScore = maxPossibleScore(currentParameters);

  // Memoized setter function for the current provider
  const setCurrentParameters = (updater: React.SetStateAction<ScoringParameter[]>) => {
    setAllParameters((prevAll) => {
      const otherProviderParams = prevAll.filter((p) => p.providerId !== selectedProviderId);
      const currentProviderParams = prevAll.filter((p) => p.providerId === selectedProviderId);
      const updated = typeof updater === 'function' ? updater(currentProviderParams) : updater;
      return [...otherProviderParams, ...updated];
    });
  };

  const handleAddParameter = () => {
    if (!selectedProviderId) return;
    if (scoringReadOnly) {
      toast({
        title: t('page.notAuthorized'),
        description: t('rules.notAuthorizedEdit'),
        variant: 'destructive',
      });
      return;
    }
    const newParam: ScoringParameter = {
      id: `param-${Date.now()}`,
      providerId: selectedProviderId,
      name: '',
      weight: 10,
      rules: [],
    };
    setCurrentParameters((prev) => [...prev, newParam]);
    setOpenParams((prev) => [...prev, newParam.id]);
  };

  const handleUpdateParameter = (paramId: string, field: 'name' | 'weight', value: any) => {
    if (scoringReadOnly) return;
    setCurrentParameters(
      produce((draft) => {
        const param = draft.find((p) => p.id === paramId);
        if (!param) return;
        if (field === 'name') {
          param.name = value;
          // Every rule reads its parameter's field.
          (param.rules || []).forEach((rule) => {
            rule.field = value;
          });
        } else {
          param.weight = value;
        }
      }),
    );
  };

  const handleRemoveParameter = (paramId: string) => {
    if (scoringReadOnly) return;
    setCurrentParameters((prev) => prev.filter((p) => p.id !== paramId));
  };

  const handleAddRule = (paramId: string) => {
    if (scoringReadOnly) return;
    setCurrentParameters(
      produce((draft) => {
        const param = draft.find((p) => p.id === paramId);
        if (param) {
          const field = customParams.find((f) => f.value === param.name);
          const newRule: Rule = {
            id: `rule-${Date.now()}`,
            parameterId: param.id,
            field: param.name,
            condition: field?.type === 'select' ? '==' : '>',
            value: '',
            score: 0,
          };
          if (!param.rules) param.rules = [];
          param.rules.push(newRule);
        }
      }),
    );
  };

  const handleUpdateRule = (paramId: string, ruleId: string, updatedRule: Rule) => {
    if (scoringReadOnly) return;
    setCurrentParameters(
      produce((draft) => {
        const param = draft.find((p) => p.id === paramId);
        if (param && param.rules) {
          const ruleIndex = param.rules.findIndex((r) => r.id === ruleId);
          if (ruleIndex !== -1) {
            param.rules[ruleIndex] = updatedRule;
          }
        }
      }),
    );
  };

  const handleRemoveRule = (paramId: string, ruleId: string) => {
    if (scoringReadOnly) return;
    setCurrentParameters(
      produce((draft) => {
        const param = draft.find((p) => p.id === paramId);
        if (param && param.rules) {
          param.rules = param.rules.filter((r) => r.id !== ruleId);
        }
      }),
    );
  };

  const totalWeights = useMemo(() => {
    return currentParameters.reduce((sum, param) => sum + Number(param.weight || 0), 0);
  }, [currentParameters]);

  const currentProvider = providers.find((p) => p.id === selectedProviderId);
  const providerProducts = useMemo(() => currentProvider?.products || [], [currentProvider]);

  const handleOpenSaveDialog = () => {
    if (scoringReadOnly) {
      toast({
        title: t('page.notAuthorized'),
        description: t('rules.notAuthorizedSubmit'),
        variant: 'destructive',
      });
      return;
    }
    if (problems.length > 0) {
      setShowProblems(true);
      toast({
        title: t('rules.fixTitle'),
        description: problems.slice(0, 3).join(' '),
        variant: 'destructive',
      });
      return;
    }
    // Pre-select the products the current rules are in effect for.
    const latest = scoringHistory[0];
    const inEffect = new Set(latest?.activeProducts ?? []);
    setSelectedProducts(
      Object.fromEntries(providerProducts.map((p) => [p.id, inEffect.has(p.name)])),
    );
    setIsApplyDialogOpen(true);
  };

  const tierProblems = useMemo(
    () => tierWarnings(t, maxScore, providerProducts),
    [t, maxScore, providerProducts],
  );
  const chosenProductIds = Object.keys(selectedProducts).filter((id) => selectedProducts[id]);
  const chosenHaveTierProblems = chosenProductIds.some((id) => tierProblems[id]);

  const handleSaveAndApply = async () => {
    if (!selectedProviderId) return;
    if (scoringReadOnly) {
      toast({
        title: t('page.notAuthorized'),
        description: t('rules.notAuthorizedSubmit'),
        variant: 'destructive',
      });
      return;
    }

    setIsSaving(true);
    try {
      const appliedProducts = providerProducts.filter((p) => chosenProductIds.includes(p.id));
      const payload = {
        original: baseline[selectedProviderId] ?? [],
        // Every rule reads its parameter's field.
        updated: currentParameters.map((p) => ({
          ...p,
          rules: (p.rules || []).map((r) => ({ ...r, field: p.name })),
        })),
        appliedProductIds: chosenProductIds,
        provider: currentProvider
          ? { id: currentProvider.id, name: currentProvider.name }
          : { id: selectedProviderId, name: '' },
        appliedProducts: appliedProducts.map((p) => ({ id: p.id, name: p.name })),
      };
      await postPendingChange(
        {
          entityType: 'ScoringRules',
          entityId: selectedProviderId,
          changeType: 'UPDATE',
          payload: JSON.stringify(payload),
        },
        t('page.submitFailed'),
      );

      toast({
        title: t('rules.submittedTitle'),
        description: t('rules.submittedBody'),
      });
      setIsApplyDialogOpen(false);
      setSelectedProducts({});
      await fetchStatus(selectedProviderId).catch(() => undefined);
    } catch (error: any) {
      toast({
        title: t('rules.submitError'),
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestoreFromHistory = () => {
    if (!restoringHistoryItem) return;
    try {
      const paramsFromHistory = restoringHistoryItem.parameters;
      if (Array.isArray(paramsFromHistory)) {
        const loaded = paramsFromHistory.map((p, i) => ({
          ...p,
          id: `param-${Date.now()}-${i}`,
          providerId: selectedProviderId,
          rules: (p.rules || []).map((r, j) => ({ ...r, id: `rule-${Date.now()}-${i}-${j}` })),
        }));
        setCurrentParameters(loaded);
        setOpenParams((prev) => [...prev, ...loaded.map((p) => p.id)]);
        setTab('scorecard');
        toast({
          title: t('rules.loadedTitle'),
          description: t('rules.loadedBody', { version: restoringHistoryItem.version }),
        });
      } else {
        throw new Error(t('rules.invalidHistory'));
      }
    } catch (error: any) {
      toast({ title: t('rules.loadError'), description: error.message, variant: 'destructive' });
    } finally {
      setRestoringHistoryItem(null);
    }
  };

  const discardEdits = () => {
    setCurrentParameters(baseline[selectedProviderId] ?? []);
    setShowProblems(false);
  };

  if (providers.length === 0) {
    return (
      <div className="flex-1 space-y-4 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">{t('page.title')}</h2>
        <div className="flex items-center justify-center h-64">
          <Loader className="h-8 w-8 animate-spin" />
        </div>
      </div>
    );
  }

  const usedNames = new Set(currentParameters.map((p) => p.name).filter(Boolean));
  const latestVersion = scoringHistory[0];

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">{t('page.title')}</h2>
          <p className="text-muted-foreground">{t('page.description')}</p>
        </div>
        <div className="flex items-center space-x-4">
          <Select onValueChange={setSelectedProviderId} value={selectedProviderId}>
            <SelectTrigger className="w-[280px]">
              <SelectValue placeholder={t('page.selectProvider')} />
            </SelectTrigger>
            <SelectContent>
              {providers.map((provider) => (
                <SelectItem key={provider.id} value={provider.id}>
                  {provider.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="scorecard">
            {t('page.tabs.scorecard')}
            {isDirty && (
              <span
                className="ml-2 h-2 w-2 rounded-full bg-amber-500"
                aria-label={t('page.unsaved')}
              />
            )}
          </TabsTrigger>
          <TabsTrigger value="data">{t('page.tabs.data')}</TabsTrigger>
          <TabsTrigger value="versions">{t('page.tabs.versions')}</TabsTrigger>
          <TabsTrigger value="decisions">{t('page.tabs.decisions')}</TabsTrigger>
        </TabsList>

        <TabsContent value="scorecard" className="space-y-4">
          {pending && (
            <div className="flex items-start gap-3 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                {t('rules.pending', {
                  name: pending.submittedBy,
                  date: format(new Date(pending.createdAt), 'yyyy-MM-dd HH:mm'),
                })}
              </p>
            </div>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>{t('rules.title')}</CardTitle>
                <CardDescription>
                  {latestVersion
                    ? `${t('rules.editingFrom', { version: latestVersion.version })} `
                    : ''}
                  {t('rules.howItWorks')}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                {isDirty && (
                  <>
                    <Badge variant="outline">{t('page.unsaved')}</Badge>
                    <Button variant="ghost" size="sm" onClick={discardEdits} disabled={isSaving}>
                      <RotateCcw className="mr-2 h-4 w-4" />
                      {t('rules.discard')}
                    </Button>
                  </>
                )}
                <Button
                  onClick={handleOpenSaveDialog}
                  style={{ backgroundColor: themeColor }}
                  className="text-white"
                  disabled={isSaving || scoringReadOnly || !!pending || !isDirty}
                  title={
                    pending
                      ? t('rules.pendingTooltip')
                      : !isDirty
                        ? t('rules.noChanges')
                        : undefined
                  }
                >
                  {isSaving ? (
                    <Loader className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" />
                  )}
                  {t('rules.submit')}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Accordion
                type="multiple"
                value={openParams}
                onValueChange={setOpenParams}
                className="w-full space-y-2"
              >
                {currentParameters.map((param) => {
                  const field = customParams.find((p) => p.value === param.name);
                  const ruleCount = (param.rules || []).length;
                  const best = Math.min(
                    Number(param.weight) || 0,
                    Math.max(0, ...(param.rules || []).map((r) => r.score)),
                  );
                  return (
                    <AccordionItem value={param.id} key={param.id} className="border-none">
                      <Card className="overflow-hidden">
                        <div className="flex items-center p-4 bg-muted/50">
                          <div className="flex-1 grid grid-cols-2 gap-4 items-start">
                            <div className="space-y-1">
                              <Label htmlFor={`param-name-${param.id}`}>
                                {t('rules.parameter')}
                              </Label>
                              <Select
                                value={param.name}
                                onValueChange={(value) =>
                                  handleUpdateParameter(param.id, 'name', value)
                                }
                              >
                                <SelectTrigger
                                  id={`param-name-${param.id}`}
                                  className="w-full bg-background shadow-sm focus:ring-2 focus:ring-(--ring-color)"
                                  style={{ '--ring-color': themeColor } as React.CSSProperties}
                                  disabled={scoringReadOnly}
                                >
                                  <SelectValue placeholder={t('rules.selectField')} />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectGroup>
                                    <SelectLabel>{t('rules.fields')}</SelectLabel>
                                    {customParams.length > 0 ? (
                                      customParams.map((f) => (
                                        <SelectItem
                                          key={f.value}
                                          value={f.value}
                                          // A field used twice would be counted twice.
                                          disabled={
                                            f.value !== param.name && usedNames.has(f.value)
                                          }
                                        >
                                          {f.label}
                                          {f.protected ? t('rules.protectedSuffix') : ''}
                                        </SelectItem>
                                      ))
                                    ) : (
                                      <div className="text-xs text-muted-foreground px-2 py-1.5">
                                        {t('rules.noFields')}
                                      </div>
                                    )}
                                  </SelectGroup>
                                </SelectContent>
                              </Select>
                              {field?.protected && (
                                <p className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                                  <AlertTriangle className="h-3 w-3" />
                                  {t('rules.protectedWarning')}
                                </p>
                              )}
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`param-weight-${param.id}`}>
                                {t('rules.weight')}
                              </Label>
                              <Input
                                id={`param-weight-${param.id}`}
                                type="number"
                                value={param.weight}
                                onChange={(e) =>
                                  handleUpdateParameter(
                                    param.id,
                                    'weight',
                                    parseInt(e.target.value) || 0,
                                  )
                                }
                                className="w-full bg-background"
                                disabled={scoringReadOnly}
                              />
                              <p className="text-xs text-muted-foreground">
                                {t('rules.summary', { rules: ruleCount, points: best })}
                              </p>
                            </div>
                          </div>
                          <AccordionTrigger
                            className="ml-4 p-0 hover:no-underline"
                            aria-label={t('rules.showRules')}
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            className="ml-4"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveParameter(param.id);
                            }}
                            disabled={scoringReadOnly}
                            aria-label={t('rules.removeParameter')}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                        <AccordionContent className="p-4">
                          <div className="space-y-2">
                            {(param.rules || []).map((rule) => (
                              <RuleRow
                                key={rule.id}
                                rule={rule}
                                onUpdate={(updatedRule) =>
                                  handleUpdateRule(param.id, rule.id, updatedRule)
                                }
                                onRemove={() => handleRemoveRule(param.id, rule.id)}
                                color={themeColor}
                                maxScore={param.weight}
                                field={field}
                                readOnly={scoringReadOnly}
                              />
                            ))}
                            <Button
                              variant="outline"
                              className="w-full mt-2"
                              onClick={() => handleAddRule(param.id)}
                              disabled={scoringReadOnly || !param.name}
                            >
                              <PlusCircle className="mr-2 h-4 w-4" /> {t('rules.addRule')}
                            </Button>
                          </div>
                        </AccordionContent>
                      </Card>
                    </AccordionItem>
                  );
                })}
              </Accordion>
            </CardContent>
            <CardFooter className="flex flex-col items-stretch gap-4">
              <Button
                variant="outline"
                className="w-full"
                onClick={handleAddParameter}
                disabled={scoringReadOnly}
              >
                <PlusCircle className="mr-2 h-4 w-4" /> {t('rules.addParameter')}
              </Button>
              {showProblems && problems.length > 0 && (
                <div className="rounded-md border border-destructive/50 p-3 text-sm">
                  <p className="font-medium text-destructive">{t('rules.fixFirst')}</p>
                  <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                    {problems.map((problem) => (
                      <li key={problem}>{problem}</li>
                    ))}
                  </ul>
                </div>
              )}
              <Separator />
              <div className="flex justify-end items-baseline gap-6">
                {totalWeights !== maxScore && (
                  <span className="text-sm text-muted-foreground">
                    {t('rules.sumOfWeights', { total: totalWeights })}
                  </span>
                )}
                <span className="text-sm text-muted-foreground">{t('rules.highestScore')}</span>
                <span className="text-2xl font-bold">{maxScore}</span>
              </div>
            </CardFooter>
          </Card>

          <ScoreSimulator
            providerId={selectedProviderId}
            parameters={currentParameters}
            availableFields={customParams}
            providerColor={themeColor}
          />
        </TabsContent>

        <TabsContent value="data" className="space-y-4">
          <DataProvisioningTab
            providerId={selectedProviderId}
            initialConfigs={currentDataConfigs}
            onConfigChange={(newConfigs) => {
              setAllDataConfigs((prev) => [
                ...prev.filter((c) => c.providerId !== selectedProviderId),
                ...newConfigs,
              ]);
              fetchProviderData();
            }}
          />

          <DataFetchSettingsCard onSettings={(s) => setStatementMonths(s.statementMonths)} />

          <StatementParametersCard months={statementMonths} />

          <StatementFiguresCard />
        </TabsContent>

        <TabsContent value="decisions">
          <CreditDecisionsCard providerId={selectedProviderId} products={providerProducts} />
        </TabsContent>

        <TabsContent value="versions">
          <Card>
            <CardHeader>
              <CardTitle>{t('versions.title')}</CardTitle>
              <CardDescription>{t('versions.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              {isHistoryLoading ? (
                <div className="text-center p-8">
                  <Loader className="h-6 w-6 animate-spin mx-auto" />
                </div>
              ) : scoringHistory.length > 0 ? (
                <ul className="space-y-4">
                  {scoringHistory.map((item) => (
                    <li
                      key={item.id}
                      className="p-4 border rounded-md flex justify-between items-center gap-4"
                    >
                      <div className="space-y-1">
                        <p className="font-semibold">
                          {t('versions.version', { version: item.version })}
                          <span className="ml-2 font-normal text-muted-foreground">
                            {formatDate(new Date(item.savedAt), locale, {
                              dateStyle: 'long',
                              timeStyle: 'short',
                            })}
                          </span>
                        </p>
                        {(item.submittedBy || item.approvedBy) && (
                          <p className="text-sm text-muted-foreground">
                            {item.submittedBy &&
                              t('versions.submittedBy', { name: item.submittedBy })}
                            {item.submittedBy && item.approvedBy && ' · '}
                            {item.approvedBy && t('versions.approvedBy', { name: item.approvedBy })}
                          </p>
                        )}
                        <p className="text-sm text-muted-foreground">
                          {t('versions.appliedTo')}{' '}
                          <span className="font-medium text-foreground">
                            {item.appliedProducts.map((p) => p.product.name).join(', ') ||
                              t('versions.none')}
                          </span>
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {item.activeProducts.length > 0 ? (
                            item.activeProducts.map((name) => (
                              <Badge key={name} variant="secondary">
                                {t('versions.inEffect', { product: name })}
                              </Badge>
                            ))
                          ) : (
                            <Badge variant="outline">{t('versions.notInEffect')}</Badge>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setViewingHistoryItem(item)}
                        >
                          <Eye className="mr-2 h-4 w-4" />
                          {t('versions.view')}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setRestoringHistoryItem(item)}
                          disabled={scoringReadOnly}
                        >
                          <FileClock className="mr-2 h-4 w-4" />
                          {t('versions.load')}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground text-center p-8">
                  {t('versions.empty')}
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={isApplyDialogOpen} onOpenChange={setIsApplyDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('apply.title')}</DialogTitle>
            <DialogDescription>{t('apply.description', { max: maxScore })}</DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-3">
            <Label>{t('apply.productsOf', { provider: currentProvider?.name ?? '' })}</Label>
            {providerProducts.map((product) => (
              <div key={product.id} className="space-y-1">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id={`product-${product.id}`}
                    checked={selectedProducts[product.id] || false}
                    onCheckedChange={(checked) =>
                      setSelectedProducts((prev) => ({ ...prev, [product.id]: !!checked }))
                    }
                    disabled={scoringReadOnly}
                  />
                  <label
                    htmlFor={`product-${product.id}`}
                    className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                  >
                    {product.name}
                    {product.isSalaryAdvance && (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        {t('apply.salaryAdvance')}
                      </span>
                    )}
                  </label>
                </div>
                {tierProblems[product.id] && (
                  <p className="ml-6 text-xs text-destructive">{tierProblems[product.id]}</p>
                )}
              </div>
            ))}
            {providerProducts.length === 0 && (
              <p className="text-sm text-muted-foreground">{t('apply.noProducts')}</p>
            )}
          </div>
          <DialogFooter className="pt-4">
            <DialogClose asChild>
              <Button variant="outline">{t('apply.cancel')}</Button>
            </DialogClose>
            <Button
              onClick={handleSaveAndApply}
              style={{ backgroundColor: themeColor }}
              className="text-white"
              disabled={
                isSaving ||
                scoringReadOnly ||
                chosenProductIds.length === 0 ||
                chosenHaveTierProblems
              }
            >
              {isSaving && <Loader className="mr-2 h-4 w-4 animate-spin" />}
              {t('apply.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!viewingHistoryItem}
        onOpenChange={(open) => !open && setViewingHistoryItem(null)}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t('versions.version', { version: viewingHistoryItem?.version ?? '' })}
            </DialogTitle>
            <DialogDescription>
              {viewingHistoryItem &&
                formatDate(new Date(viewingHistoryItem.savedAt), locale, {
                  dateStyle: 'long',
                  timeStyle: 'short',
                })}
              {viewingHistoryItem &&
                ` · ${t('versions.highest', { max: maxPossibleScore(viewingHistoryItem.parameters) })}`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {(viewingHistoryItem?.parameters || []).map((param, i) => (
              <div key={`${param.name}-${i}`} className="rounded-md border p-3">
                <p className="font-medium">
                  {param.name}
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    {t('versions.weight', { weight: param.weight })}
                  </span>
                </p>
                <ul className="mt-1 space-y-0.5 text-sm text-muted-foreground">
                  {(param.rules || []).map((rule, j) => (
                    <li key={j}>
                      {t('versions.ruleLine', {
                        rule: describeRule(t, rule.condition, rule.value),
                        points: rule.score,
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!restoringHistoryItem} onOpenChange={() => setRestoringHistoryItem(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('versions.loadTitle', { version: restoringHistoryItem?.version ?? '' })}
            </AlertDialogTitle>
            <AlertDialogDescription>{t('versions.loadBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('versions.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRestoreFromHistory}
              style={{ backgroundColor: themeColor }}
              className="text-white"
            >
              {t('versions.loadConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type UploadRow = DataProvisioningUpload & { pendingDeletion?: boolean };
type PendingUpload = {
  id: string;
  fileName: string | null;
  createdAt: string;
  submittedBy: string;
};
type ConfigWithUploads = DataProvisioningConfig & {
  uploads?: UploadRow[];
  pendingUploads?: PendingUpload[];
};

/** Customer info fetched from the bank for every borrower; kept by name (see the borrowers module). */
const EXTERNAL_CUSTOMER_INFO = 'ExternalCustomerInfo';
const UPLOADS_PER_PAGE = 10;
/** An Ethiopian mobile number written locally (0911223344 / 911223344); borrowers are 2519…. */
const LOCAL_PHONE = /^0?9\d{8}$/;
type PhoneChoice = 'convert' | 'keep' | 'cancel';

/** A file's content as base64, for the change request. */
function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function DataProvisioningTab({
  providerId,
  initialConfigs,
  onConfigChange,
}: {
  providerId: string;
  initialConfigs: DataProvisioningConfig[];
  onConfigChange: (newConfigs: DataProvisioningConfig[]) => void;
}) {
  const t = useTranslations('scoring');
  const { toast } = useToast();
  const { canModule } = usePermissions();
  // Scoring page should be governed by scoring-engine permissions.
  const canCreateType = canModule('scoring-engine', 'create');
  const canUpdateType = canModule('scoring-engine', 'update');
  const canDeleteType = canModule('scoring-engine', 'delete');
  const canUploadFile = canModule('scoring-engine', 'create');
  const canDeleteUpload = canModule('scoring-engine', 'delete');
  const [configs, setConfigs] = useState(initialConfigs as ConfigWithUploads[]);
  const [isConfigDialogOpen, setIsConfigDialogOpen] = useState(false);
  const [editingConfig, setEditingConfig] = useState<DataProvisioningConfig | null>(null);
  const [deletingConfigId, setDeletingConfigId] = useState<string | null>(null);
  const [uploadingConfigId, setUploadingConfigId] = useState<string | null>(null);
  const fileInputRefs = React.useRef<Record<string, React.RefObject<HTMLInputElement>>>({});
  const [viewingUpload, setViewingUpload] = useState<DataProvisioningUpload | null>(null);
  const [deletingUpload, setDeletingUpload] = useState<DataProvisioningUpload | null>(null);
  const [uploadPages, setUploadPages] = useState<Record<string, number>>({});
  const [phonePrompt, setPhonePrompt] = useState<{
    count: number;
    examples: string[];
    resolve: (choice: PhoneChoice) => void;
  } | null>(null);

  useEffect(() => {
    setConfigs(initialConfigs as ConfigWithUploads[]);
  }, [initialConfigs]);

  const handleOpenDialog = (config: DataProvisioningConfig | null = null) => {
    if (config) {
      if (!canUpdateType) {
        toast({
          title: t('page.notAuthorized'),
          description: t('data.notAuthorizedUpdate'),
          variant: 'destructive',
        });
        return;
      }
    } else {
      if (!canCreateType) {
        toast({
          title: t('page.notAuthorized'),
          description: t('data.notAuthorizedCreate'),
          variant: 'destructive',
        });
        return;
      }
    }
    setEditingConfig(config);
    setIsConfigDialogOpen(true);
  };

  const handleDeleteConfig = async (configId: string) => {
    if (!canDeleteType) {
      toast({
        title: t('page.notAuthorized'),
        description: t('data.notAuthorizedDelete'),
        variant: 'destructive',
      });
      return;
    }
    try {
      const configToDelete = configs.find((c) => c.id === configId);
      if (!configToDelete) throw new Error(t('data.configNotFound'));

      await postPendingChange(
        {
          entityType: 'DataProvisioningConfig',
          entityId: configId,
          changeType: 'DELETE',
          payload: JSON.stringify({ original: { ...configToDelete, uploads: undefined } }),
        },
        t('page.submitFailed'),
      );
      toast({
        title: t('data.deletionSubmitted'),
        description: t('data.deletionSubmittedBody', { name: configToDelete.name }),
      });

      const newConfigs = produce(configs, (draft) => {
        const config = draft.find((c) => c.id === configId);
        if (config) {
          config.status = 'PENDING_APPROVAL';
        }
      });
      onConfigChange(newConfigs);
    } catch (error: any) {
      toast({ title: t('page.error'), description: error.message, variant: 'destructive' });
    } finally {
      setDeletingConfigId(null);
    }
  };

  const handleSaveConfig = async (
    config: Omit<DataProvisioningConfig, 'providerId' | 'id' | 'uploads'> & { id?: string },
  ) => {
    const isEditing = !!config.id;
    if (isEditing ? !canUpdateType : !canCreateType) {
      toast({
        title: t('page.notAuthorized'),
        description: t('data.notAuthorizedModify'),
        variant: 'destructive',
      });
      return;
    }
    try {
      const originalConfig = isEditing ? configs.find((c) => c.id === config.id) : null;
      const changeType = isEditing ? 'UPDATE' : 'CREATE';
      const entityId = isEditing ? config.id : undefined;
      const original = originalConfig
        ? { ...originalConfig, uploads: undefined, pendingUploads: undefined }
        : null;

      const payload = {
        original,
        updated: { ...original, ...config },
        created: !isEditing ? { ...config, providerId } : null,
      };

      await postPendingChange(
        {
          entityType: 'DataProvisioningConfig',
          entityId,
          changeType,
          payload: JSON.stringify(payload),
        },
        t('page.submitFailed'),
      );
      toast({
        title: t('data.submitted'),
        description: t('data.changesSubmitted', { name: config.name }),
      });

      if (isEditing) {
        const newConfigs = produce(configs, (draft) => {
          const cfg = draft.find((c) => c.id === config.id);
          if (cfg) {
            cfg.status = 'PENDING_APPROVAL';
          }
        });
        onConfigChange(newConfigs);
      }
    } catch (error: any) {
      toast({ title: t('page.error'), description: error.message, variant: 'destructive' });
    }
  };

  if (configs) {
    configs.forEach((config) => {
      if (!fileInputRefs.current[config.id]) {
        fileInputRefs.current[config.id] =
          React.createRef<HTMLInputElement>() as React.RefObject<HTMLInputElement>;
      }
    });
  }

  const handleExcelUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
    config: DataProvisioningConfig,
  ) => {
    const input = event.target;
    if (!canUploadFile) {
      toast({
        title: t('page.notAuthorized'),
        description: t('data.notAuthorizedUpload'),
        variant: 'destructive',
      });
      input.value = '';
      return;
    }
    const file = input.files?.[0];
    if (!file) return;

    setUploadingConfigId(config.id);
    try {
      // Client-side validation: reject unsupported types and oversized files before sending
      const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
      const allowedTypes = ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];

      const fileName = file.name || '';

      // One .xlsx extension, nothing executable hidden in front of it.
      if (fileNameProblem(fileName, ['xlsx'])) {
        throw new Error(t('upload.onlyXlsx'));
      }

      // Validate file type (MIME type) - be lenient with MIME type as browsers may vary
      if (file.type && !allowedTypes.includes(file.type) && !file.type.includes('sheet')) {
        throw new Error(t('upload.onlyXlsx'));
      }

      if (file.size > MAX_FILE_SIZE) {
        throw new Error(t('upload.tooLarge'));
      }

      // Parse the Excel file to validate headers match config columns
      const buffer = await file.arrayBuffer();
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer);
      const worksheet = workbook.worksheets[0];

      if (!worksheet) {
        throw new Error(t('upload.noSheet'));
      }

      // Extract headers from the first row
      const headerRow = worksheet.getRow(1);
      const uploadedHeaders: string[] = [];
      const columnCount = worksheet.columnCount || 0;
      for (let i = 1; i <= columnCount; i++) {
        const cell = headerRow.getCell(i);
        const text = (cell.text ?? cell.value) as any;
        const header = text?.toString?.().trim() || '';
        if (header) uploadedHeaders.push(header);
      }

      if (uploadedHeaders.length === 0) {
        throw new Error(t('upload.noHeader'));
      }

      const configColumns = config.columns || [];
      const expectedColumnNames = configColumns.map((c) => c.name);

      if (expectedColumnNames.length === 0) {
        throw new Error(t('upload.noColumns'));
      }

      const idColumn = configColumns.find((c) => c.isIdentifier);
      if (!idColumn) {
        throw new Error(t('upload.noIdentifier'));
      }

      const normalizeHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');
      const normalizedUploadedHeaders = uploadedHeaders.map(normalizeHeader);
      const normalizedIdColumnName = normalizeHeader(idColumn.name);

      if (!normalizedUploadedHeaders.includes(normalizedIdColumnName)) {
        throw new Error(
          t('upload.missingIdentifier', {
            column: idColumn.name,
            found: uploadedHeaders.join(', '),
          }),
        );
      }

      const missingColumns = expectedColumnNames.filter((expected) => {
        const normalizedExpected = normalizeHeader(expected);
        return !normalizedUploadedHeaders.includes(normalizedExpected);
      });

      if (missingColumns.length > 0) {
        throw new Error(t('upload.missingColumns', { columns: missingColumns.join(', ') }));
      }

      // Check row count - must have at least 1 data row
      let dataRowCount = 0;
      for (let r = 2; r <= worksheet.rowCount; r++) {
        const row = worksheet.getRow(r);
        let hasData = false;
        for (let c = 1; c <= columnCount; c++) {
          const val = row.getCell(c).value;
          if (val !== null && val !== undefined && String(val).trim() !== '') {
            hasData = true;
            break;
          }
        }
        if (hasData) dataRowCount++;
      }

      if (dataRowCount === 0) {
        throw new Error(t('upload.noRows'));
      }

      // Validate identifier column values - ensure no empty identifiers
      const idColumnIndex = normalizedUploadedHeaders.indexOf(normalizedIdColumnName) + 1;
      let emptyIdCount = 0;
      for (let r = 2; r <= worksheet.rowCount; r++) {
        const row = worksheet.getRow(r);
        const idValue = row.getCell(idColumnIndex).value;
        if (idValue === null || idValue === undefined || String(idValue).trim() === '') {
          let hasOtherData = false;
          for (let c = 1; c <= columnCount; c++) {
            if (c !== idColumnIndex) {
              const val = row.getCell(c).value;
              if (val !== null && val !== undefined && String(val).trim() !== '') {
                hasOtherData = true;
                break;
              }
            }
          }
          if (hasOtherData) emptyIdCount++;
        }
      }

      if (emptyIdCount > 0) {
        throw new Error(t('upload.emptyIds', { count: emptyIdCount, column: idColumn.name }));
      }

      // Identifiers as they will be stored (the backend's identifierOf): leading zeros a number
      // format shows are kept; numbers over 15 digits have already lost digits in Excel.
      let tooLong = 0;
      const localPhones: string[] = [];
      for (let r = 2; r <= worksheet.rowCount; r++) {
        const cell = worksheet.getRow(r).getCell(idColumnIndex);
        let value: any = cell.value;
        if (value && typeof value === 'object' && 'result' in value) value = value.result;
        if (typeof value === 'number') {
          if (Number.isInteger(value) && Math.abs(value) > Number.MAX_SAFE_INTEGER) {
            tooLong++;
            continue;
          }
          let text = String(value);
          if (cell.numFmt && /^0+$/.test(cell.numFmt))
            text = text.padStart(cell.numFmt.length, '0');
          value = text;
        }
        if (typeof value === 'string' && LOCAL_PHONE.test(value.trim())) {
          localPhones.push(value.trim());
        }
      }
      if (tooLong > 0) {
        throw new Error(t('upload.tooLong', { count: tooLong, column: idColumn.name }));
      }
      let phonesTo251 = false;
      if (localPhones.length > 0) {
        const choice = await new Promise<PhoneChoice>((resolve) =>
          setPhonePrompt({ count: localPhones.length, examples: localPhones.slice(0, 3), resolve }),
        );
        setPhonePrompt(null);
        if (choice === 'cancel') return;
        phonesTo251 = choice === 'convert';
      }

      await postPendingChange(
        {
          entityType: 'DataProvisioningUpload',
          entityId: config.id, // Use configId as entityId for context
          changeType: 'CREATE',
          payload: JSON.stringify({
            created: {
              configId: config.id,
              fileName: file.name,
              fileContent: toBase64(buffer),
              phonesTo251,
            },
          }),
        },
        t('page.submitFailed'),
      );

      toast({
        title: t('data.submitted'),
        description: t('data.fileSubmitted', { file: file.name, rows: dataRowCount }),
      });
      // The list shows the upload awaiting approval (read back from the server).
      onConfigChange(configs);
    } catch (error: any) {
      toast({
        title: t('data.uploadFailed'),
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setUploadingConfigId(null);
      input.value = '';
    }
  };

  const handleDeleteUpload = async () => {
    if (!deletingUpload) return;
    if (!canDeleteUpload) {
      toast({
        title: t('page.notAuthorized'),
        description: t('data.notAuthorizedRemove'),
        variant: 'destructive',
      });
      return;
    }

    try {
      await postPendingChange(
        {
          entityType: 'DataProvisioningUpload',
          entityId: deletingUpload.id,
          changeType: 'DELETE',
          payload: JSON.stringify({
            original: {
              id: deletingUpload.id,
              name: deletingUpload.fileName,
              fileName: deletingUpload.fileName,
              configId: deletingUpload.configId,
              rowCount: deletingUpload.rowCount,
              uploadedAt: deletingUpload.uploadedAt,
            },
          }),
        },
        t('page.submitFailed'),
      );
      toast({
        title: t('data.removalSubmitted'),
        description: t('data.removalSubmittedBody', { file: deletingUpload.fileName }),
      });
      onConfigChange(configs);
    } catch (error: any) {
      toast({ title: t('page.error'), description: error.message, variant: 'destructive' });
    } finally {
      setDeletingUpload(null);
    }
  };

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex justify-between items-start">
            <div>
              <CardTitle>{t('data.title')}</CardTitle>
              <CardDescription>{t('data.description')}</CardDescription>
            </div>
            <div className="flex items-center gap-4">
              {canCreateType && (
                <Button onClick={() => handleOpenDialog()}>
                  <PlusCircle className="h-4 w-4 mr-2" /> {t('data.addType')}
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {configs?.map((config) => {
            const isPending = config.status === 'PENDING_APPROVAL';
            const isCustomerInfo = config.name === EXTERNAL_CUSTOMER_INFO;
            const uploads = (config.uploads || []) as UploadRow[];
            const pendingUploads = config.pendingUploads || [];
            const pageCount = Math.max(1, Math.ceil(uploads.length / UPLOADS_PER_PAGE));
            const page = Math.min(uploadPages[config.id] ?? 1, pageCount);
            const pageUploads = uploads.slice(
              (page - 1) * UPLOADS_PER_PAGE,
              page * UPLOADS_PER_PAGE,
            );
            const isUploading = uploadingConfigId === config.id;
            return (
              <Card key={config.id} className="mb-4">
                <CardHeader className="flex flex-row justify-between items-center">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-lg">{config.name}</CardTitle>
                      {isPending && <Badge variant="outline">{t('data.pendingApproval')}</Badge>}
                      {isCustomerInfo && <Badge variant="secondary">{t('data.fromBank')}</Badge>}
                    </div>
                    {isCustomerInfo && (
                      <p className="text-xs text-muted-foreground">{t('data.customerInfoNote')}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {canUpdateType && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => handleOpenDialog(config)}
                        disabled={isPending}
                        aria-label={t('data.editType')}
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                    )}
                    {canDeleteType && !isCustomerInfo && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-destructive"
                        onClick={() => setDeletingConfigId(config.id)}
                        disabled={isPending}
                        aria-label={t('data.deleteType')}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent>
                  <h4 className="font-medium mb-2">{t('data.columns')}</h4>
                  <div className="mb-4 flex flex-wrap gap-2">
                    {(config.columns || []).map((col) => (
                      <Badge key={col.id} variant="outline" className="font-normal">
                        {col.name}
                        <span className="ml-1 text-xs opacity-60">
                          {t(`typeDialog.${col.type === 'string' ? 'text' : col.type}`)}
                        </span>
                        {col.isIdentifier && (
                          <span className="ml-1 font-semibold">· {t('data.id')}</span>
                        )}
                      </Badge>
                    ))}
                  </div>
                  <Separator />
                  <div className="mt-4">
                    <div className="flex justify-between items-center mb-2">
                      <h4 className="font-medium">{t('data.uploadHistory')}</h4>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isUploading || isPending || !canUploadFile}
                        onClick={() => fileInputRefs.current[config.id]?.current?.click()}
                      >
                        {isUploading ? (
                          <Loader className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Upload className="h-4 w-4 mr-2" />
                        )}
                        {t('data.uploadFile')}
                      </Button>
                      <input
                        type="file"
                        ref={fileInputRefs.current[config.id]}
                        className="hidden"
                        accept=".xlsx"
                        onChange={(e) => handleExcelUpload(e, config)}
                      />
                    </div>
                    <div className="border rounded-md">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>{t('data.fileName')}</TableHead>
                            <TableHead>{t('data.rows')}</TableHead>
                            <TableHead>{t('data.uploadedBy')}</TableHead>
                            <TableHead>{t('data.date')}</TableHead>
                            <TableHead className="text-right">{t('data.actions')}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {pendingUploads.map((pendingUpload) => (
                            <TableRow key={pendingUpload.id} className="opacity-80">
                              <TableCell className="font-medium flex items-center gap-2">
                                <Clock className="h-4 w-4 text-amber-500" />
                                {pendingUpload.fileName ?? t('data.file')}
                                <Badge variant="outline">{t('data.awaitingApproval')}</Badge>
                              </TableCell>
                              <TableCell>—</TableCell>
                              <TableCell>{pendingUpload.submittedBy}</TableCell>
                              <TableCell>
                                {format(new Date(pendingUpload.createdAt), 'yyyy-MM-dd HH:mm')}
                              </TableCell>
                              <TableCell />
                            </TableRow>
                          ))}
                          {pageUploads.map((upload) => (
                            <TableRow key={upload.id}>
                              <TableCell
                                className="font-medium flex items-center gap-2 cursor-pointer hover:underline"
                                onClick={() => setViewingUpload(upload)}
                              >
                                <FileClock className="h-4 w-4 text-muted-foreground" />
                                {upload.fileName}
                                {upload.pendingDeletion && (
                                  <Badge variant="outline">{t('data.removalPending')}</Badge>
                                )}
                              </TableCell>
                              <TableCell>{upload.rowCount}</TableCell>
                              <TableCell>{upload.uploadedBy}</TableCell>
                              <TableCell>
                                {format(new Date(upload.uploadedAt), 'yyyy-MM-dd HH:mm')}
                              </TableCell>
                              <TableCell className="text-right">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-destructive"
                                  onClick={() => setDeletingUpload(upload)}
                                  disabled={!canDeleteUpload || upload.pendingDeletion}
                                  aria-label={t('data.removeUpload')}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                          {uploads.length === 0 && pendingUploads.length === 0 && (
                            <TableRow>
                              <TableCell
                                colSpan={5}
                                className="text-center text-muted-foreground h-24"
                              >
                                {t('data.noFiles')}
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                    {pageCount > 1 && (
                      <div className="mt-2 flex items-center justify-end gap-2 text-sm text-muted-foreground">
                        <span>
                          {t('data.page', { page, pages: pageCount, count: uploads.length })}
                        </span>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-8 w-8"
                          disabled={page <= 1}
                          onClick={() => setUploadPages((p) => ({ ...p, [config.id]: page - 1 }))}
                          aria-label={t('data.previous')}
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-8 w-8"
                          disabled={page >= pageCount}
                          onClick={() => setUploadPages((p) => ({ ...p, [config.id]: page + 1 }))}
                          aria-label={t('data.next')}
                        >
                          <ChevronRight className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
          {!configs?.length && (
            <div className="text-center text-muted-foreground py-8">{t('data.noTypes')}</div>
          )}
        </CardContent>
      </Card>

      <DataProvisioningDialog
        isOpen={isConfigDialogOpen}
        onClose={() => setIsConfigDialogOpen(false)}
        onSave={handleSaveConfig}
        config={editingConfig}
        readOnly={editingConfig ? !canUpdateType : !canCreateType}
      />

      <AlertDialog open={!!deletingConfigId} onOpenChange={() => setDeletingConfigId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('data.deleteTypeTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('data.deleteTypeBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('data.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => handleDeleteConfig(deletingConfigId!)}
              className="bg-destructive hover:bg-destructive/90"
              disabled={!canDeleteType}
            >
              {t('data.deleteTypeConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deletingUpload} onOpenChange={() => setDeletingUpload(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('data.removeTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('data.removeBody', { rows: deletingUpload?.rowCount ?? 0 })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('data.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteUpload}
              className="bg-destructive hover:bg-destructive/90"
              disabled={!canDeleteUpload}
            >
              {t('data.removeConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!phonePrompt}
        onOpenChange={(open) => !open && phonePrompt?.resolve('cancel')}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('upload.phonesTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('upload.phonesBody', {
                count: phonePrompt?.count ?? 0,
                examples: phonePrompt?.examples.join(', ') ?? '',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => phonePrompt?.resolve('cancel')}>
              {t('upload.cancel')}
            </AlertDialogCancel>
            <Button variant="outline" onClick={() => phonePrompt?.resolve('keep')}>
              {t('upload.phonesKeep')}
            </Button>
            <AlertDialogAction onClick={() => phonePrompt?.resolve('convert')}>
              {t('upload.phonesConvert')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <UploadDataViewerDialog upload={viewingUpload} onClose={() => setViewingUpload(null)} />
    </>
  );
}

// Extend DataColumn state to include the raw comma-separated string for the textarea
type EditableDataColumn = DataColumn & { optionsString?: string };

function DataProvisioningDialog({
  isOpen,
  onClose,
  onSave,
  config,
  readOnly,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSave: (
    config: Omit<DataProvisioningConfig, 'providerId' | 'id' | 'uploads'> & { id?: string },
  ) => void;
  config: DataProvisioningConfig | null;
  readOnly?: boolean;
}) {
  const t = useTranslations('scoring');
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [columns, setColumns] = useState<EditableDataColumn[]>([]);
  const isCustomerInfo = config?.name === EXTERNAL_CUSTOMER_INFO;

  useEffect(() => {
    if (isOpen) {
      if (config) {
        setName(config.name);
        setColumns(
          config.columns.map((c) => ({ ...c, optionsString: (c.options || []).join(', ') })) || [],
        );
      } else {
        setName('');
        setColumns([]);
      }
    }
  }, [config, isOpen]);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) {
      toast({
        title: t('page.notAuthorized'),
        description: t('typeDialog.notAuthorizedModify'),
        variant: 'destructive',
      });
      if (event.target) event.target.value = '';
      return;
    }
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      const arrayBuffer = e.target?.result as ArrayBuffer;
      try {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(arrayBuffer);
        const worksheet = workbook.worksheets[0]!;
        const headers: string[] = [];
        const headerRow = worksheet.getRow(1);
        headerRow.eachCell((cell) => {
          const text = (cell.text ?? cell.value) as any;
          headers.push(text?.toString?.() || '');
        });

        setColumns(
          headers.map((header, index) => ({
            id: `col-${Date.now()}-${index}`,
            name: header,
            type: 'string', // default type
            isIdentifier: index === 0, // default first column as identifier
            options: [],
            optionsString: '',
          })),
        );
      } catch (err) {
        console.error('Failed to parse Excel file', err);
        toast({
          title: t('page.error'),
          description: t('typeDialog.parseError'),
          variant: 'destructive',
        });
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleColumnChange = (
    index: number,
    field: keyof EditableDataColumn,
    value: string | boolean,
  ) => {
    if (readOnly) return;
    setColumns(
      produce((draft) => {
        if (field === 'isIdentifier' && typeof value === 'boolean') {
          // Ensure only one column can be the identifier
          draft.forEach((col, i) => {
            col.isIdentifier = i === index ? value : false;
          });
        } else {
          (draft[index] as any)[field] = value;
        }
      }),
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) {
      toast({
        title: t('page.notAuthorized'),
        description: t('typeDialog.notAuthorizedSubmit'),
        variant: 'destructive',
      });
      return;
    }
    if (!columns.some((c) => c.isIdentifier)) {
      toast({
        title: t('page.error'),
        description: t('typeDialog.markIdentifier'),
        variant: 'destructive',
      });
      return;
    }

    // Process the final columns array before saving
    const finalColumns = columns.map((col) => {
      const { optionsString, ...rest } = col;
      const finalOptions = optionsString
        ? optionsString
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
      return { ...rest, options: finalOptions };
    });

    onSave({ id: config?.id, name, columns: finalColumns });
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {config ? t('typeDialog.editTitle') : t('typeDialog.createTitle')}
          </DialogTitle>
          <DialogDescription>
            {config ? t('typeDialog.editDescription') : t('typeDialog.createDescription')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 py-4">
          <div>
            <Label htmlFor="data-type-name">{t('typeDialog.name')}</Label>
            <Input
              id="data-type-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('typeDialog.namePlaceholder')}
              required
              disabled={!!readOnly || isCustomerInfo}
            />
          </div>

          <div>
            <Label htmlFor="file-upload">{t('typeDialog.sampleFile')}</Label>
            <Input
              id="file-upload"
              type="file"
              accept=".xlsx"
              onChange={handleFileUpload}
              disabled={!!readOnly || isCustomerInfo}
            />
            <p className="text-xs text-muted-foreground mt-1">{t('typeDialog.sampleHint')}</p>
          </div>

          {columns.length > 0 && (
            <div>
              <Label>{t('typeDialog.configure')}</Label>
              <div className="space-y-4 mt-2 border p-4 rounded-md max-h-[50vh] overflow-y-auto">
                {columns.map((col, index) => (
                  <div key={col.id} className="space-y-2 p-2 rounded-md bg-muted/50">
                    <div className="grid grid-cols-12 items-center gap-2">
                      <Input
                        className="col-span-5"
                        value={col.name}
                        onChange={(e) => handleColumnChange(index, 'name', e.target.value)}
                        required
                        disabled={!!readOnly}
                      />
                      <Select
                        value={col.type}
                        onValueChange={(value: 'string' | 'number' | 'date') =>
                          handleColumnChange(index, 'type', value)
                        }
                      >
                        <SelectTrigger className="col-span-3" disabled={!!readOnly}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="string">{t('typeDialog.text')}</SelectItem>
                          <SelectItem value="number">{t('typeDialog.number')}</SelectItem>
                          <SelectItem value="date">{t('typeDialog.date')}</SelectItem>
                        </SelectContent>
                      </Select>
                      <div className="col-span-4 flex items-center justify-end space-x-2">
                        <Checkbox
                          id={`is-identifier-${col.id}`}
                          checked={col.isIdentifier}
                          onCheckedChange={(checked) =>
                            handleColumnChange(index, 'isIdentifier', !!checked)
                          }
                          disabled={!!readOnly}
                        />
                        <Label
                          htmlFor={`is-identifier-${col.id}`}
                          className="text-sm text-muted-foreground whitespace-nowrap"
                        >
                          {t('typeDialog.isIdentifier')}
                        </Label>
                      </div>
                    </div>
                    {col.type === 'string' && (
                      <div className="space-y-1">
                        <Label
                          htmlFor={`options-${col.id}`}
                          className="text-xs text-muted-foreground"
                        >
                          {t('typeDialog.options')}
                        </Label>
                        <Textarea
                          id={`options-${col.id}`}
                          placeholder={t('typeDialog.optionsPlaceholder')}
                          className="text-xs"
                          value={col.optionsString || ''}
                          onChange={(e) =>
                            handleColumnChange(index, 'optionsString', e.target.value)
                          }
                          disabled={!!readOnly}
                        />
                        <p className="text-xs text-muted-foreground">
                          {t('typeDialog.optionsHint')}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {t('typeDialog.cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!!readOnly}>
              {t('typeDialog.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function UploadDataViewerDialog({
  upload,
  onClose,
}: {
  upload: DataProvisioningUpload | null;
  onClose: () => void;
}) {
  const t = useTranslations('scoring');
  const [data, setData] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const rowsPerPage = 100;

  // Another file opens on its first page.
  useEffect(() => {
    setPage(1);
  }, [upload?.id]);

  useEffect(() => {
    if (upload) {
      const fetchData = async () => {
        setIsLoading(true);
        try {
          const response = await bffFetch(
            `/api/settings/data-provisioning-uploads/view?uploadId=${upload.id}&page=${page}&limit=${rowsPerPage}`,
          );
          if (!response.ok) {
            throw new Error('Failed to fetch uploaded data');
          }
          const result = await response.json();
          setData(result.data);
          setTotalPages(Math.max(1, result.totalPages));
          setTotalRows(result.totalRows);
        } catch (error) {
          console.error(error);
        } finally {
          setIsLoading(false);
        }
      };
      fetchData();
    }
  }, [upload, page]);

  if (!upload) return null;

  const headers = data.length > 0 ? Object.keys(data[0]) : [];

  return (
    <Dialog open={!!upload} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{t('viewer.title', { file: upload.fileName })}</DialogTitle>
          <DialogDescription>
            {t('viewer.showing', { shown: data.length, total: totalRows })}
          </DialogDescription>
        </DialogHeader>
        <div className="grow overflow-auto border rounded-md">
          {isLoading ? (
            <div className="flex items-center justify-center h-full">
              <Loader className="h-8 w-8 animate-spin" />
            </div>
          ) : (
            <Table>
              <TableHeader className="sticky top-0 bg-background">
                <TableRow>
                  {headers.map((header) => (
                    <TableHead key={header} className="capitalize">
                      {header.replace(/([A-Z])/g, ' $1')}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((row, rowIndex) => (
                  <TableRow key={rowIndex}>
                    {headers.map((header) => (
                      <TableCell key={`${rowIndex}-${header}`}>
                        {typeof row[header] === 'object' && row[header] !== null
                          ? JSON.stringify(row[header])
                          : row[header]}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
        <DialogFooter className="justify-between items-center pt-4">
          <span className="text-sm text-muted-foreground">
            {t('viewer.page', { page, pages: totalPages })}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setPage((p) => p - 1)} disabled={page === 1}>
              <ChevronLeft className="h-4 w-4 mr-2" /> {t('viewer.previous')}
            </Button>
            <Button
              variant="outline"
              onClick={() => setPage((p) => p + 1)}
              disabled={page >= totalPages}
            >
              {t('viewer.next')} <ChevronRight className="h-4 w-4 ml-2" />
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
