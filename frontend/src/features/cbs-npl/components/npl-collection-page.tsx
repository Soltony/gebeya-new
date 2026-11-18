'use client';

/* Moved from gebeya/src/app/admin/npl-collection/page.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Button } from '@/shared/shadcn/button';
import { Badge } from '@/shared/shadcn/badge';
import { Input } from '@/shared/shadcn/input';
import { Checkbox } from '@/shared/shadcn/checkbox';
import { Skeleton } from '@/shared/shadcn/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/shared/shadcn/alert-dialog';
import {
  AlertTriangle,
  ArrowDownToLine,
  Banknote,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Inbox,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { format } from 'date-fns';
import * as ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { cn } from '@/shared/gebeya/lib/utils';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { formatDate } from '@/shared/lib/format';
import { useCodeLabel, useServerText } from '@/shared/gebeya/hooks/use-labels';
interface UploadBatch {
  id: string;
  source: 'MANUAL' | 'SCHEDULED';
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  accountsSentCount: number;
  totalReceived: number | null;
  insertedCount: number | null;
  alreadyExistsCount: number | null;
  httpStatus: number | null;
  errorMessage: string | null;
  triggeredByUserId: string | null;
  startedAt: string;
  finishedAt: string | null;
}

interface Notification {
  id: string;
  correlationId: string;
  externalReference: string | null;
  accountNumber: string;
  creditedAmount: number;
  providerId: string | null;
  processStatus: string;
  resultMessage: string | null;
  borrowerId: string | null;
  loanId: string | null;
  paymentId: string | null;
  repayHttpStatus: number | null;
  repayTransactionId: string | null;
  repayDebitAmount: number | null;
  repayDebitAccount: string | null;
  repayCreditAccount: string | null;
  attempts: number;
  receivedAt: string;
  lastAttemptAt: string | null;
}

interface NotificationSummary {
  total: number;
  byStatus: Record<string, number>;
  totalCredited: number;
  totalDebited: number;
}

interface Deletion {
  id: string;
  accountNumber: string;
  source: 'MANUAL' | 'AUTO';
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  httpStatus: number | null;
  reason: string | null;
  borrowerId: string | null;
  triggeredByUserId: string | null;
  errorMessage: string | null;
  createdAt: string;
  finishedAt: string | null;
}

const PAGE_SIZE = 20;

// Cap accounts per delete request to stay within the API limit (see route).
const DELETE_BATCH_SIZE = 200;

/** Statuses that mean the credit still needs a human or a retry. */
const ATTENTION_STATUSES = ['PENDING', 'FAILED', 'UNMATCHED_ACCOUNT'];

const formatAmount = (n: number | null | undefined) => {
  if (n == null || isNaN(n)) return '—';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
};

/** `UNMATCHED_ACCOUNT` -> `Unmatched account`, for card hints and spreadsheets. */
const prettyStatus = (s: string) =>
  s
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());

const statusBadgeVariant = (status: string) => {
  switch (status) {
    case 'SUCCESS':
    case 'REPAID':
      return 'default' as const;
    case 'PARTIAL_REPAID':
      return 'secondary' as const;
    case 'FAILED':
    case 'UNMATCHED_ACCOUNT':
      return 'destructive' as const;
    case 'DUPLICATE':
    case 'NO_OUTSTANDING':
      return 'outline' as const;
    default:
      return 'secondary' as const;
  }
};

type StatTone = 'default' | 'success' | 'warning' | 'danger' | 'info';

const TONE_CLASSES: Record<StatTone, string> = {
  default: 'bg-muted text-foreground',
  success: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400',
  warning: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400',
  danger: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400',
  info: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-400',
};

/** Summary card shown above each tab's table. */
function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'default',
  loading,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: typeof Inbox;
  tone?: StatTone;
  loading?: boolean;
}) {
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          {loading ? (
            <Skeleton className="mt-2 h-7 w-24" />
          ) : (
            <p className="mt-1 truncate text-2xl font-bold" title={value}>
              {value}
            </p>
          )}
          {hint ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        <div
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
            TONE_CLASSES[tone],
          )}
        >
          <Icon className="h-4 w-4" />
        </div>
      </CardContent>
    </Card>
  );
}

/** From/To day filter shared by the three history tables. Values are `yyyy-MM-dd`. */
function DateRangeFilter({
  from,
  to,
  onFromChange,
  onToChange,
  onClear,
}: {
  from: string;
  to: string;
  onFromChange: (v: string) => void;
  onToChange: (v: string) => void;
  onClear: () => void;
}) {
  const t = useTranslations('cbsNpl.nplCollectionPage');
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">{t('from')}</span>
        <Input
          type="date"
          value={from}
          max={to || undefined}
          onChange={(e) => onFromChange(e.target.value)}
          className="w-[160px]"
        />
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">{t('to')}</span>
        <Input
          type="date"
          value={to}
          min={from || undefined}
          onChange={(e) => onToChange(e.target.value)}
          className="w-[160px]"
        />
      </div>
      {(from || to) && (
        <Button variant="ghost" size="sm" onClick={onClear} title={t('clearDateFilter')}>
          <X className="mr-1 h-4 w-4" /> {t('clear')}
        </Button>
      )}
    </div>
  );
}

/** Export trigger used on every table; only one export runs at a time. */
function ExportButton({
  id,
  exporting,
  onClick,
  disabled,
}: {
  id: string;
  exporting: string | null;
  onClick: () => void;
  disabled?: boolean;
}) {
  const t = useTranslations('cbsNpl.nplCollectionPage');
  return (
    <Button variant="outline" size="sm" onClick={onClick} disabled={disabled || exporting !== null}>
      {exporting === id ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <FileSpreadsheet className="mr-2 h-4 w-4" />
      )}
      {t('exportExcel')}
    </Button>
  );
}

interface ExportColumn {
  header: string;
  key: string;
  width: number;
  numFmt?: string;
}

/** Builds a formatted .xlsx in the browser and triggers the download. */
async function downloadWorkbook(
  sheetName: string,
  columns: ExportColumn[],
  rows: Record<string, any>[],
  fileName: string,
) {
  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });

  sheet.columns = columns.map(({ header, key, width }) => ({ header, key, width }));
  columns.forEach((col, i) => {
    if (col.numFmt) sheet.getColumn(i + 1).numFmt = col.numFmt;
  });

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.alignment = { vertical: 'middle' };
  headerRow.height = 20;
  headerRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } } };
  });

  rows.forEach((row) => sheet.addRow(row));
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };

  const buffer = await workbook.xlsx.writeBuffer();
  saveAs(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    fileName,
  );
}

/** `NPL_CBS_Uploads_20260730.xlsx`, with the filtered range in the name when one is set. */
const exportFileName = (base: string, from: string, to: string) => {
  const range = from || to ? `_${from || 'start'}_to_${to || 'today'}` : '';
  return `${base}${range}_${format(new Date(), 'yyyyMMdd')}.xlsx`;
};

export default function NplCollectionPage() {
  const serverText = useServerText();
  const codeLabel = useCodeLabel();
  const locale = useLocale();
  const t = useTranslations('cbsNpl.nplCollectionPage');
  useRequirePermission(['npl-collection', 'npl']);
  const { toast } = useToast();

  const [tab, setTab] = useState<'uploads' | 'notifications' | 'cleanup'>('uploads');
  const [exporting, setExporting] = useState<string | null>(null);

  // Upload state
  const [uploads, setUploads] = useState<UploadBatch[]>([]);
  const [uploadsLoading, setUploadsLoading] = useState(true);
  const [uploadsPage, setUploadsPage] = useState(1);
  const [uploadsTotal, setUploadsTotal] = useState(0);
  const [uploadsTotalPages, setUploadsTotalPages] = useState(1);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadsFrom, setUploadsFrom] = useState('');
  const [uploadsTo, setUploadsTo] = useState('');

  // Notifications state
  const [notifs, setNotifs] = useState<Notification[]>([]);
  const [notifsLoading, setNotifsLoading] = useState(true);
  const [notifsPage, setNotifsPage] = useState(1);
  const [notifsTotal, setNotifsTotal] = useState(0);
  const [notifsTotalPages, setNotifsTotalPages] = useState(1);
  const [summary, setSummary] = useState<NotificationSummary | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [notifsFrom, setNotifsFrom] = useState('');
  const [notifsTo, setNotifsTo] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [retryingId, setRetryingId] = useState<string | null>(null);

  // Cleanup state
  const [stale, setStale] = useState<string[]>([]);
  const [staleTotal, setStaleTotal] = useState(0);
  const [staleLoading, setStaleLoading] = useState(true);
  const [stalePage, setStalePage] = useState(1);
  const [staleTotalPages, setStaleTotalPages] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [manualAccount, setManualAccount] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState<{ done: number; total: number } | null>(
    null,
  );

  const [deletions, setDeletions] = useState<Deletion[]>([]);
  const [deletionsLoading, setDeletionsLoading] = useState(true);
  const [deletionsPage, setDeletionsPage] = useState(1);
  const [deletionsTotal, setDeletionsTotal] = useState(0);
  const [deletionsTotalPages, setDeletionsTotalPages] = useState(1);
  const [deletionsFrom, setDeletionsFrom] = useState('');
  const [deletionsTo, setDeletionsTo] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setNotifsPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const uploadsQuery = useMemo(() => {
    const p = new URLSearchParams({ page: String(uploadsPage), limit: String(PAGE_SIZE) });
    if (uploadsFrom) p.set('from', uploadsFrom);
    if (uploadsTo) p.set('to', uploadsTo);
    return p.toString();
  }, [uploadsPage, uploadsFrom, uploadsTo]);

  const notifsQuery = useMemo(() => {
    const p = new URLSearchParams({ page: String(notifsPage), limit: String(PAGE_SIZE) });
    if (statusFilter && statusFilter !== 'all') p.set('status', statusFilter);
    if (debouncedSearch) p.set('search', debouncedSearch);
    if (notifsFrom) p.set('from', notifsFrom);
    if (notifsTo) p.set('to', notifsTo);
    return p.toString();
  }, [notifsPage, statusFilter, debouncedSearch, notifsFrom, notifsTo]);

  const deletionsQuery = useMemo(() => {
    const p = new URLSearchParams({ page: String(deletionsPage), limit: String(PAGE_SIZE) });
    if (deletionsFrom) p.set('from', deletionsFrom);
    if (deletionsTo) p.set('to', deletionsTo);
    return p.toString();
  }, [deletionsPage, deletionsFrom, deletionsTo]);

  const fetchUploads = async () => {
    setUploadsLoading(true);
    try {
      const res = await bffFetch(`/api/cbs/npl/upload?${uploadsQuery}`);
      if (!res.ok) throw new Error(t('failedToLoadUploads'));
      const data = await res.json();
      setUploads(data.rows || []);
      setUploadsTotal(data.total || 0);
      setUploadsTotalPages(data.totalPages || 1);
    } catch (e: any) {
      toast({ title: t('error'), description: e?.message ?? String(e), variant: 'destructive' });
    } finally {
      setUploadsLoading(false);
    }
  };

  const fetchNotifications = async () => {
    setNotifsLoading(true);
    try {
      const res = await bffFetch(`/api/cbs/notifications?${notifsQuery}`);
      if (!res.ok) throw new Error(t('failedToLoadNotifications'));
      const data = await res.json();
      setNotifs(data.rows || []);
      setNotifsTotal(data.total || 0);
      setNotifsTotalPages(data.totalPages || 1);
      setSummary(data.summary ?? null);
    } catch (e: any) {
      toast({ title: t('error'), description: e?.message ?? String(e), variant: 'destructive' });
    } finally {
      setNotifsLoading(false);
    }
  };

  const fetchStale = async () => {
    setStaleLoading(true);
    try {
      const params = new URLSearchParams({ page: String(stalePage), limit: String(PAGE_SIZE) });
      const res = await bffFetch(`/api/cbs/npl/stale?${params}`);
      if (!res.ok) throw new Error(t('failedToLoadCleanup'));
      const data = await res.json();
      setStale(data.rows || []);
      setStaleTotal(data.total || 0);
      setStaleTotalPages(data.totalPages || 1);
      // Drop any selections that are no longer on the current page list.
      setSelected((prev) => {
        const next = new Set<string>();
        for (const acc of data.rows || []) if (prev.has(acc)) next.add(acc);
        return next;
      });
    } catch (e: any) {
      toast({ title: t('error'), description: e?.message ?? String(e), variant: 'destructive' });
    } finally {
      setStaleLoading(false);
    }
  };

  const fetchDeletions = async () => {
    setDeletionsLoading(true);
    try {
      const res = await bffFetch(`/api/cbs/npl/delete?${deletionsQuery}`);
      if (!res.ok) throw new Error(t('failedToLoadDeletion'));
      const data = await res.json();
      setDeletions(data.rows || []);
      setDeletionsTotal(data.total || 0);
      setDeletionsTotalPages(data.totalPages || 1);
    } catch (e: any) {
      toast({ title: t('error'), description: e?.message ?? String(e), variant: 'destructive' });
    } finally {
      setDeletionsLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'uploads') void fetchUploads();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, uploadsQuery]);

  useEffect(() => {
    if (tab === 'notifications') void fetchNotifications();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, notifsQuery]);

  useEffect(() => {
    if (tab === 'cleanup') void fetchStale();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, stalePage]);

  useEffect(() => {
    if (tab === 'cleanup') void fetchDeletions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, deletionsQuery]);

  const handleRunUpload = async () => {
    setIsUploading(true);
    try {
      const res = await bffFetch('/api/cbs/npl/upload', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || data?.message || t('uploadFailed'));
      toast({
        title: data?.success ? t('uploadSuccessful') : t('uploadCompletedWithIssues'),
        description: t('sentInsertedExisting', {
          message: data?.message ?? '',
          accountsSentCount: data?.accountsSentCount ?? 0,
          insertedCount: data?.insertedCount ?? '—',
          alreadyExistsCount: data?.alreadyExistsCount ?? '—',
        }),
        variant: data?.success ? 'default' : 'destructive',
      });
      await fetchUploads();
    } catch (e: any) {
      toast({
        title: t('uploadFailed2'),
        description: e?.message ?? String(e),
        variant: 'destructive',
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleRetry = async (id: string) => {
    setRetryingId(id);
    try {
      const res = await bffFetch(`/api/cbs/notifications/${id}/retry`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || t('retryFailed'));
      toast({
        title: t('retryCompleted'),
        description: `${data?.status ?? ''}: ${data?.message ?? ''}`,
      });
      await fetchNotifications();
    } catch (e: any) {
      toast({
        title: t('retryFailed2'),
        description: e?.message ?? String(e),
        variant: 'destructive',
      });
    } finally {
      setRetryingId(null);
    }
  };

  /** POST account numbers to the delete endpoint, chunked to respect the API limit. */
  const runDelete = async (accountNumbers: string[], reason?: string) => {
    const accounts = Array.from(new Set(accountNumbers.map((a) => a.trim()).filter(Boolean)));
    if (accounts.length === 0) return;
    setDeleting(true);
    setDeleteProgress({ done: 0, total: accounts.length });
    let success = 0;
    let failed = 0;
    try {
      for (let i = 0; i < accounts.length; i += DELETE_BATCH_SIZE) {
        const chunk = accounts.slice(i, i + DELETE_BATCH_SIZE);
        const res = await bffFetch('/api/cbs/npl/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accountNumbers: chunk, reason }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || t('deleteRequestFailed'));
        success += data?.success ?? 0;
        failed += data?.failed ?? 0;
        setDeleteProgress({
          done: Math.min(i + chunk.length, accounts.length),
          total: accounts.length,
        });
      }
      toast({
        title: failed ? t('cleanupCompletedWithErrors') : t('cleanupCompleted'),
        description: failed
          ? t('deletedWithFailures', { success, failed })
          : t('deletedAccounts', { success }),
        variant: failed ? 'destructive' : 'default',
      });
      setSelected(new Set());
      await Promise.all([fetchStale(), fetchDeletions()]);
    } catch (e: any) {
      toast({
        title: t('cleanupFailed'),
        description: e?.message ?? String(e),
        variant: 'destructive',
      });
    } finally {
      setDeleting(false);
      setDeleteProgress(null);
    }
  };

  const handleManualDelete = async () => {
    const acc = manualAccount.trim();
    if (!acc) return;
    await runDelete([acc], 'Manual single-account deletion from NPL Collection page.');
    setManualAccount('');
  };

  const handleDeleteAll = async () => {
    try {
      const res = await bffFetch(`/api/cbs/npl/stale?all=1`);
      if (!res.ok) throw new Error(t('failedToLoadCleanup'));
      const data = await res.json();
      const accounts: string[] = data.rows || [];
      if (accounts.length === 0) {
        toast({ title: t('nothingToCleanUp'), description: t('noStaleAccountsFound') });
        return;
      }
      await runDelete(accounts, 'Bulk cleanup of accounts that exited NPL.');
    } catch (e: any) {
      toast({
        title: t('cleanupFailed'),
        description: e?.message ?? String(e),
        variant: 'destructive',
      });
    }
  };

  const toggleSelectAll = () => {
    setSelected((prev) => (prev.size === stale.length ? new Set() : new Set(stale)));
  };

  const toggleSelect = (account: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(account)) next.delete(account);
      else next.add(account);
      return next;
    });
  };

  const runExport = async (key: string, build: () => Promise<void>) => {
    setExporting(key);
    try {
      await build();
      toast({ title: t('exportReady'), description: t('theSpreadsheetHasBeen') });
    } catch (e: any) {
      toast({
        title: t('exportFailed'),
        description: e?.message ?? String(e),
        variant: 'destructive',
      });
    } finally {
      setExporting(null);
    }
  };

  /** Pulls every row matching the current filters, not just the visible page. */
  const fetchAllRows = async (path: string, query: string) => {
    const res = await bffFetch(`${path}?${query}&all=1`);
    if (!res.ok) throw new Error(t('failedToLoadRows'));
    const data = await res.json();
    if (data.truncated) {
      toast({
        title: t('exportTruncated'),
        description: t('onlyTheFirst10'),
      });
    }
    return (data.rows || []) as any[];
  };

  const exportUploads = () =>
    runExport('uploads', async () => {
      const rows: UploadBatch[] = await fetchAllRows('/api/cbs/npl/upload', uploadsQuery);
      await downloadWorkbook(
        'CBS Uploads',
        [
          { header: t('started'), key: 'startedAt', width: 20, numFmt: 'yyyy-mm-dd hh:mm:ss' },
          { header: t('finished'), key: 'finishedAt', width: 20, numFmt: 'yyyy-mm-dd hh:mm:ss' },
          { header: t('source'), key: 'source', width: 12 },
          { header: t('status'), key: 'status', width: 12 },
          { header: t('accountsSent'), key: 'accountsSentCount', width: 15, numFmt: '#,##0' },
          { header: t('received'), key: 'totalReceived', width: 12, numFmt: '#,##0' },
          { header: t('inserted'), key: 'insertedCount', width: 12, numFmt: '#,##0' },
          { header: t('alreadyExisting'), key: 'alreadyExistsCount', width: 17, numFmt: '#,##0' },
          { header: 'HTTP', key: 'httpStatus', width: 8 },
          { header: t('error'), key: 'errorMessage', width: 60 },
        ],
        rows.map((u) => ({
          ...u,
          startedAt: new Date(u.startedAt),
          finishedAt: u.finishedAt ? new Date(u.finishedAt) : null,
        })),
        exportFileName('NPL_CBS_Uploads', uploadsFrom, uploadsTo),
      );
    });

  const exportNotifications = () =>
    runExport('notifications', async () => {
      const rows: Notification[] = await fetchAllRows('/api/cbs/notifications', notifsQuery);
      await downloadWorkbook(
        'Credit Notifications',
        [
          { header: t('received'), key: 'receivedAt', width: 20, numFmt: 'yyyy-mm-dd hh:mm:ss' },
          { header: t('status'), key: 'processStatus', width: 20 },
          { header: t('account'), key: 'accountNumber', width: 20 },
          { header: t('credited'), key: 'creditedAmount', width: 15, numFmt: '#,##0.00' },
          { header: t('debited'), key: 'repayDebitAmount', width: 15, numFmt: '#,##0.00' },
          { header: t('borrower'), key: 'borrowerId', width: 22 },
          { header: t('loan'), key: 'loanId', width: 22 },
          { header: t('payment'), key: 'paymentId', width: 22 },
          { header: t('cbsTxn'), key: 'repayTransactionId', width: 22 },
          { header: t('debitAccount'), key: 'repayDebitAccount', width: 20 },
          { header: t('creditAccount'), key: 'repayCreditAccount', width: 20 },
          { header: t('correlationId'), key: 'correlationId', width: 38 },
          { header: t('externalRef'), key: 'externalReference', width: 24 },
          { header: t('provider'), key: 'providerId', width: 12 },
          { header: t('repayHttp'), key: 'repayHttpStatus', width: 12 },
          { header: t('attempts'), key: 'attempts', width: 10, numFmt: '#,##0' },
          {
            header: t('lastAttempt'),
            key: 'lastAttemptAt',
            width: 20,
            numFmt: 'yyyy-mm-dd hh:mm:ss',
          },
          { header: t('message'), key: 'resultMessage', width: 60 },
        ],
        rows.map((n) => ({
          ...n,
          processStatus: prettyStatus(n.processStatus),
          receivedAt: new Date(n.receivedAt),
          lastAttemptAt: n.lastAttemptAt ? new Date(n.lastAttemptAt) : null,
        })),
        exportFileName('NPL_Credit_Notifications', notifsFrom, notifsTo),
      );
    });

  const exportDeletions = () =>
    runExport('deletions', async () => {
      const rows: Deletion[] = await fetchAllRows('/api/cbs/npl/delete', deletionsQuery);
      await downloadWorkbook(
        'CBS Deletions',
        [
          { header: t('requested'), key: 'createdAt', width: 20, numFmt: 'yyyy-mm-dd hh:mm:ss' },
          { header: t('finished'), key: 'finishedAt', width: 20, numFmt: 'yyyy-mm-dd hh:mm:ss' },
          { header: t('account'), key: 'accountNumber', width: 20 },
          { header: t('source'), key: 'source', width: 12 },
          { header: t('status'), key: 'status', width: 12 },
          { header: 'HTTP', key: 'httpStatus', width: 8 },
          { header: t('borrower'), key: 'borrowerId', width: 22 },
          { header: t('reason'), key: 'reason', width: 45 },
          { header: t('error'), key: 'errorMessage', width: 60 },
        ],
        rows.map((d) => ({
          ...d,
          createdAt: new Date(d.createdAt),
          finishedAt: d.finishedAt ? new Date(d.finishedAt) : null,
        })),
        exportFileName('NPL_CBS_Deletions', deletionsFrom, deletionsTo),
      );
    });

  const exportStale = () =>
    runExport('stale', async () => {
      const res = await bffFetch(`/api/cbs/npl/stale?all=1`);
      if (!res.ok) throw new Error(t('failedToLoadCleanup'));
      const data = await res.json();
      const accounts: string[] = data.rows || [];
      await downloadWorkbook(
        'Pending Cleanup',
        [{ header: t('accountNumber2'), key: 'accountNumber', width: 24 }],
        accounts.map((accountNumber) => ({ accountNumber })),
        exportFileName('NPL_Pending_Cleanup', '', ''),
      );
    });

  const latestUpload = uploads[0];
  const attentionCount = summary
    ? ATTENTION_STATUSES.reduce((sum, s) => sum + (summary.byStatus[s] ?? 0), 0)
    : 0;
  const repaidCount = summary
    ? (summary.byStatus.REPAID ?? 0) + (summary.byStatus.PARTIAL_REPAID ?? 0)
    : 0;

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">{t('nplCollection')}</h2>
          <p className="text-muted-foreground">{t('digitalLoanRepaymentWorkflow')}</p>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as 'uploads' | 'notifications' | 'cleanup')}>
        <TabsList>
          <TabsTrigger value="uploads">{t('cbsUploads')}</TabsTrigger>
          <TabsTrigger value="notifications">{t('creditNotifications')}</TabsTrigger>
          <TabsTrigger value="cleanup">{t('accountCleanup')}</TabsTrigger>
        </TabsList>

        <TabsContent value="uploads" className="space-y-4 pt-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatTile
              label={t('batchesInRange')}
              value={uploadsTotal.toLocaleString()}
              hint={
                uploadsFrom || uploadsTo ? t('matchingTheSelectedDates') : t('allUploadsToDate')
              }
              icon={Upload}
              tone="info"
              loading={uploadsLoading}
            />
            <StatTile
              label={t('lastUpload')}
              value={
                latestUpload
                  ? formatDate(new Date(latestUpload.startedAt), locale, {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '—'
              }
              hint={latestUpload ? prettyStatus(latestUpload.status) : t('noUploadsYet')}
              icon={Clock}
              tone={
                latestUpload?.status === 'SUCCESS'
                  ? 'success'
                  : latestUpload?.status === 'FAILED'
                    ? 'danger'
                    : 'default'
              }
              loading={uploadsLoading}
            />
            <StatTile
              label={t('accountsSentLast')}
              value={latestUpload ? latestUpload.accountsSentCount.toLocaleString() : '—'}
              hint={
                latestUpload
                  ? t('newExisting', {
                      insertedCount: latestUpload.insertedCount ?? '—',
                      alreadyExistsCount: latestUpload.alreadyExistsCount ?? '—',
                    })
                  : undefined
              }
              icon={Send}
              loading={uploadsLoading}
            />
          </div>

          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">{t('eachDayTheSystem')}</p>
            <Button onClick={handleRunUpload} disabled={isUploading}>
              {isUploading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-2 h-4 w-4" />
              )}
              {isUploading ? t('uploading') : t('uploadNplListNow')}
            </Button>
          </div>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle>{t('recentBulkUploads')}</CardTitle>
                  <CardDescription>
                    {t('outboundCallsTo')} <code>{t('postApiV1Notification')}</code>
                    {t('theCbsEchoesBack')}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <DateRangeFilter
                    from={uploadsFrom}
                    to={uploadsTo}
                    onFromChange={(v) => {
                      setUploadsFrom(v);
                      setUploadsPage(1);
                    }}
                    onToChange={(v) => {
                      setUploadsTo(v);
                      setUploadsPage(1);
                    }}
                    onClear={() => {
                      setUploadsFrom('');
                      setUploadsTo('');
                      setUploadsPage(1);
                    }}
                  />
                  <ExportButton
                    id="uploads"
                    exporting={exporting}
                    onClick={() => void exportUploads()}
                    disabled={uploadsTotal === 0}
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead>{t('started')}</TableHead>
                      <TableHead>{t('source')}</TableHead>
                      <TableHead>{t('status')}</TableHead>
                      <TableHead className="text-right">{t('sent')}</TableHead>
                      <TableHead className="text-right">{t('received')}</TableHead>
                      <TableHead className="text-right">{t('inserted')}</TableHead>
                      <TableHead className="text-right">{t('existing')}</TableHead>
                      <TableHead>{t('http')}</TableHead>
                      <TableHead>{t('error')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {uploadsLoading ? (
                      <TableRow>
                        <TableCell colSpan={9} className="h-24 text-center">
                          <Loader2 className="h-6 w-6 animate-spin mx-auto" />
                        </TableCell>
                      </TableRow>
                    ) : uploads.length ? (
                      uploads.map((u) => (
                        <TableRow key={u.id}>
                          <TableCell className="whitespace-nowrap">
                            {format(new Date(u.startedAt), 'yyyy-MM-dd HH:mm:ss')}
                          </TableCell>
                          <TableCell>
                            <Badge variant={u.source === 'MANUAL' ? 'secondary' : 'outline'}>
                              {codeLabel(u.source)}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant={statusBadgeVariant(u.status)}>
                              {codeLabel(u.status)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {u.accountsSentCount}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {u.totalReceived ?? '—'}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {u.insertedCount ?? '—'}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {u.alreadyExistsCount ?? '—'}
                          </TableCell>
                          <TableCell className="font-mono">{u.httpStatus ?? '—'}</TableCell>
                          <TableCell className="max-w-[300px] truncate text-xs text-red-600">
                            {u.errorMessage || ''}
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={9} className="h-24 text-center">
                          {uploadsFrom || uploadsTo ? t('noUploadsInThe') : t('noUploadsYetClick')}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              <div className="flex items-center justify-between px-4 py-3 border-t">
                <span className="text-sm text-muted-foreground">
                  {t('pageOf', { uploadsPage, uploadsTotalPages })}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setUploadsPage((p) => Math.max(1, p - 1))}
                    disabled={uploadsPage <= 1}
                  >
                    <ChevronLeft className="h-4 w-4" /> {t('prev')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setUploadsPage((p) => Math.min(uploadsTotalPages, p + 1))}
                    disabled={uploadsPage >= uploadsTotalPages}
                  >
                    {t('next')} <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="notifications" className="space-y-4 pt-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              label={t('notifications')}
              value={(summary?.total ?? notifsTotal).toLocaleString()}
              hint={
                notifsFrom || notifsTo || debouncedSearch || statusFilter !== 'all'
                  ? t('matchingTheCurrentFilters')
                  : t('allCreditsReceived')
              }
              icon={Inbox}
              tone="info"
              loading={notifsLoading}
            />
            <StatTile
              label={t('creditedByCbs')}
              value={formatAmount(summary?.totalCredited ?? 0)}
              hint={t('totalDepositsDetected')}
              icon={ArrowDownToLine}
              loading={notifsLoading}
            />
            <StatTile
              label={t('recovered')}
              value={formatAmount(summary?.totalDebited ?? 0)}
              hint={t('repaymentSPosted', { repaidCount: repaidCount.toLocaleString() })}
              icon={Banknote}
              tone="success"
              loading={notifsLoading}
            />
            <StatTile
              label={t('needsAttention')}
              value={attentionCount.toLocaleString()}
              hint={t('pendingFailedOrUnmatched')}
              icon={AlertTriangle}
              tone={attentionCount > 0 ? 'danger' : 'success'}
              loading={notifsLoading}
            />
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div className="relative flex-1 min-w-[280px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('searchByAccountCorrelationid')}
                className="pl-9"
              />
            </div>
            <Select
              value={statusFilter}
              onValueChange={(v) => {
                setStatusFilter(v);
                setNotifsPage(1);
              }}
            >
              <SelectTrigger className="w-[210px]">
                <SelectValue placeholder={t('allStatuses')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('allStatuses')}</SelectItem>
                <SelectItem value="PENDING">{t('pending')}</SelectItem>
                <SelectItem value="REPAID">{t('repaid')}</SelectItem>
                <SelectItem value="PARTIAL_REPAID">{t('partialRepaid')}</SelectItem>
                <SelectItem value="NO_OUTSTANDING">{t('noOutstanding')}</SelectItem>
                <SelectItem value="UNMATCHED_ACCOUNT">{t('unmatchedAccount')}</SelectItem>
                <SelectItem value="DUPLICATE">{t('duplicate')}</SelectItem>
                <SelectItem value="FAILED">{t('failed')}</SelectItem>
              </SelectContent>
            </Select>
            <DateRangeFilter
              from={notifsFrom}
              to={notifsTo}
              onFromChange={(v) => {
                setNotifsFrom(v);
                setNotifsPage(1);
              }}
              onToChange={(v) => {
                setNotifsTo(v);
                setNotifsPage(1);
              }}
              onClear={() => {
                setNotifsFrom('');
                setNotifsTo('');
                setNotifsPage(1);
              }}
            />
            <ExportButton
              id="notifications"
              exporting={exporting}
              onClick={() => void exportNotifications()}
              disabled={notifsTotal === 0}
            />
            <Button
              variant="outline"
              onClick={() => void fetchNotifications()}
              disabled={notifsLoading}
            >
              {notifsLoading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              {t('refresh')}
            </Button>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>{t('inboundCreditNotifications')}</CardTitle>
              <CardDescription>
                {t('notificationsReceivedFromThe')} <code>{t('postApiV1Notification2')}</code>{' '}
                {t('forUpToThe')}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead>{t('received')}</TableHead>
                      <TableHead>{t('status')}</TableHead>
                      <TableHead>{t('account')}</TableHead>
                      <TableHead className="text-right">{t('credited')}</TableHead>
                      <TableHead className="text-right">{t('debited')}</TableHead>
                      <TableHead>{t('loan')}</TableHead>
                      <TableHead>{t('cbsTxn')}</TableHead>
                      <TableHead>{t('attempts')}</TableHead>
                      <TableHead>{t('message')}</TableHead>
                      <TableHead className="text-right">{t('action')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {notifsLoading ? (
                      <TableRow>
                        <TableCell colSpan={10} className="h-24 text-center">
                          <Loader2 className="h-6 w-6 animate-spin mx-auto" />
                        </TableCell>
                      </TableRow>
                    ) : notifs.length ? (
                      notifs.map((n) => {
                        const canRetry = [
                          'PENDING',
                          'FAILED',
                          'UNMATCHED_ACCOUNT',
                          'NO_OUTSTANDING',
                        ].includes(n.processStatus);
                        return (
                          <TableRow key={n.id}>
                            <TableCell className="whitespace-nowrap">
                              {format(new Date(n.receivedAt), 'yyyy-MM-dd HH:mm:ss')}
                            </TableCell>
                            <TableCell>
                              <Badge variant={statusBadgeVariant(n.processStatus)}>
                                {n.processStatus.replace(/_/g, ' ')}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-xs">{n.accountNumber}</TableCell>
                            <TableCell className="text-right font-mono">
                              {formatAmount(n.creditedAmount)}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {formatAmount(n.repayDebitAmount)}
                            </TableCell>
                            <TableCell className="font-mono text-xs">{n.loanId ?? '—'}</TableCell>
                            <TableCell className="font-mono text-xs">
                              {n.repayTransactionId ?? '—'}
                            </TableCell>
                            <TableCell className="font-mono text-center">{n.attempts}</TableCell>
                            <TableCell
                              className={cn(
                                'max-w-[280px] truncate text-xs',
                                n.processStatus === 'FAILED' ||
                                  n.processStatus === 'UNMATCHED_ACCOUNT'
                                  ? 'text-red-600'
                                  : '',
                              )}
                            >
                              {n.resultMessage ?? ''}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={!canRetry || retryingId === n.id}
                                onClick={() => handleRetry(n.id)}
                              >
                                {retryingId === n.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  t('retry')
                                )}
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    ) : (
                      <TableRow>
                        <TableCell colSpan={10} className="h-24 text-center">
                          {notifsFrom || notifsTo || debouncedSearch || statusFilter !== 'all'
                            ? t('noCreditNotificationsMatch')
                            : t('noCreditNotificationsReceived')}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              <div className="flex items-center justify-between px-4 py-3 border-t">
                <span className="text-sm text-muted-foreground">
                  {t('pageOf2', { notifsPage, notifsTotalPages })}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setNotifsPage((p) => Math.max(1, p - 1))}
                    disabled={notifsPage <= 1}
                  >
                    <ChevronLeft className="h-4 w-4" /> {t('prev')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setNotifsPage((p) => Math.min(notifsTotalPages, p + 1))}
                    disabled={notifsPage >= notifsTotalPages}
                  >
                    {t('next')} <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="cleanup" className="space-y-4 pt-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatTile
              label={t('pendingCleanup')}
              value={staleTotal.toLocaleString()}
              hint={t('stillMonitoredByCbs')}
              icon={AlertTriangle}
              tone={staleTotal > 0 ? 'warning' : 'success'}
              loading={staleLoading}
            />
            <StatTile
              label={t('deletionsInRange')}
              value={deletionsTotal.toLocaleString()}
              hint={
                deletionsFrom || deletionsTo ? t('matchingTheSelectedDates') : t('allDeleteCallsTo')
              }
              icon={Trash2}
              tone="info"
              loading={deletionsLoading}
            />
            <StatTile
              label={t('selected')}
              value={selected.size.toLocaleString()}
              hint={t('accountsTickedOnThis')}
              icon={CheckCircle2}
            />
          </div>

          <p className="text-sm text-muted-foreground">
            {t('removeAccountsFromCbs')} <code>{t('deleteApiV1Notification')}</code>
            {t('accountsAreNowDeleted')}
          </p>

          {/* Manual single-account delete */}
          <Card>
            <CardHeader>
              <CardTitle>{t('deleteASpecificAccount')}</CardTitle>
              <CardDescription>{t('enterAnAccountNumber')}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={manualAccount}
                  onChange={(e) => setManualAccount(e.target.value)}
                  placeholder={t('accountNumber')}
                  className="max-w-xs font-mono"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleManualDelete();
                  }}
                />
                <Button
                  variant="destructive"
                  onClick={() => void handleManualDelete()}
                  disabled={deleting || !manualAccount.trim()}
                >
                  {deleting ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="mr-2 h-4 w-4" />
                  )}
                  {t('deleteFromCbs')}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Stale candidates */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle>{t('accountsPendingCleanup')}</CardTitle>
                  <CardDescription>
                    {t('previouslyUploadedToCbs')}
                    {staleTotal > 0 ? t('accountSFound', { staleTotal }) : ''}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ExportButton
                    id="stale"
                    exporting={exporting}
                    onClick={() => void exportStale()}
                    disabled={staleTotal === 0}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void fetchStale()}
                    disabled={staleLoading || deleting}
                  >
                    {staleLoading ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="mr-2 h-4 w-4" />
                    )}
                    {t('recompute')}
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() =>
                      void runDelete(
                        Array.from(selected),
                        'Bulk cleanup of accounts that exited NPL.',
                      )
                    }
                    disabled={deleting || selected.size === 0}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />{' '}
                    {t('deleteSelected', { size: selected.size })}
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={deleting || staleTotal === 0}
                      >
                        {deleting && deleteProgress ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            {deleteProgress.done}/{deleteProgress.total}
                          </>
                        ) : (
                          <>
                            <Trash2 className="mr-2 h-4 w-4" /> {t('deleteAll', { staleTotal })}
                          </>
                        )}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          {t('deleteAllAccountS', { staleTotal })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          {t('thisRemovesEveryAccount')}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void handleDeleteAll()}>
                          {t('deleteAll2')}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead className="w-[48px]">
                        <Checkbox
                          checked={stale.length > 0 && selected.size === stale.length}
                          onCheckedChange={toggleSelectAll}
                          aria-label={t('selectAll')}
                        />
                      </TableHead>
                      <TableHead>{t('accountNumber2')}</TableHead>
                      <TableHead className="text-right">{t('action')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {staleLoading ? (
                      <TableRow>
                        <TableCell colSpan={3} className="h-24 text-center">
                          <Loader2 className="h-6 w-6 animate-spin mx-auto" />
                        </TableCell>
                      </TableRow>
                    ) : stale.length ? (
                      stale.map((acc) => (
                        <TableRow key={acc}>
                          <TableCell>
                            <Checkbox
                              checked={selected.has(acc)}
                              onCheckedChange={() => toggleSelect(acc)}
                              aria-label={t('select', { acc })}
                            />
                          </TableCell>
                          <TableCell className="font-mono text-sm">{acc}</TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={deleting}
                              onClick={() =>
                                void runDelete(
                                  [acc],
                                  'Manual single-account deletion from NPL Collection page.',
                                )
                              }
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={3} className="h-24 text-center">
                          {t('noAccountsPendingCleanup')}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              <div className="flex items-center justify-between px-4 py-3 border-t">
                <span className="text-sm text-muted-foreground">
                  {t('pageOf3', { stalePage, staleTotalPages })}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setStalePage((p) => Math.max(1, p - 1))}
                    disabled={stalePage <= 1}
                  >
                    <ChevronLeft className="h-4 w-4" /> {t('prev')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setStalePage((p) => Math.min(staleTotalPages, p + 1))}
                    disabled={stalePage >= staleTotalPages}
                  >
                    {t('next')} <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Deletion history */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <CardTitle>{t('recentDeletions')}</CardTitle>
                  <CardDescription>{t('outboundDeleteCallsTo')}</CardDescription>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <DateRangeFilter
                    from={deletionsFrom}
                    to={deletionsTo}
                    onFromChange={(v) => {
                      setDeletionsFrom(v);
                      setDeletionsPage(1);
                    }}
                    onToChange={(v) => {
                      setDeletionsTo(v);
                      setDeletionsPage(1);
                    }}
                    onClear={() => {
                      setDeletionsFrom('');
                      setDeletionsTo('');
                      setDeletionsPage(1);
                    }}
                  />
                  <ExportButton
                    id="deletions"
                    exporting={exporting}
                    onClick={() => void exportDeletions()}
                    disabled={deletionsTotal === 0}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void fetchDeletions()}
                    disabled={deletionsLoading}
                  >
                    {deletionsLoading ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="mr-2 h-4 w-4" />
                    )}
                    {t('refresh')}
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead>{t('when')}</TableHead>
                      <TableHead>{t('account')}</TableHead>
                      <TableHead>{t('source')}</TableHead>
                      <TableHead>{t('status')}</TableHead>
                      <TableHead>{t('http')}</TableHead>
                      <TableHead>{t('reason')}</TableHead>
                      <TableHead>{t('error')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {deletionsLoading ? (
                      <TableRow>
                        <TableCell colSpan={7} className="h-24 text-center">
                          <Loader2 className="h-6 w-6 animate-spin mx-auto" />
                        </TableCell>
                      </TableRow>
                    ) : deletions.length ? (
                      deletions.map((d) => (
                        <TableRow key={d.id}>
                          <TableCell className="whitespace-nowrap">
                            {format(new Date(d.createdAt), 'yyyy-MM-dd HH:mm:ss')}
                          </TableCell>
                          <TableCell className="font-mono text-xs">{d.accountNumber}</TableCell>
                          <TableCell>
                            <Badge variant={d.source === 'MANUAL' ? 'secondary' : 'outline'}>
                              {codeLabel(d.source)}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant={statusBadgeVariant(d.status)}>
                              {codeLabel(d.status)}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono">{d.httpStatus ?? '—'}</TableCell>
                          <TableCell className="max-w-[260px] truncate text-xs text-muted-foreground">
                            {serverText(d.reason)}
                          </TableCell>
                          <TableCell className="max-w-[260px] truncate text-xs text-red-600">
                            {d.errorMessage ?? ''}
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={7} className="h-24 text-center">
                          {deletionsFrom || deletionsTo
                            ? t('noDeletionsInThe')
                            : t('noDeletionsYet')}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              <div className="flex items-center justify-between px-4 py-3 border-t">
                <span className="text-sm text-muted-foreground">
                  {t('pageOf4', { deletionsPage, deletionsTotalPages })}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDeletionsPage((p) => Math.max(1, p - 1))}
                    disabled={deletionsPage <= 1}
                  >
                    <ChevronLeft className="h-4 w-4" /> {t('prev')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDeletionsPage((p) => Math.min(deletionsTotalPages, p + 1))}
                    disabled={deletionsPage >= deletionsTotalPages}
                  >
                    {t('next')} <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
