'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { Calendar as CalendarIcon, ChevronDown, Download, Loader2, RefreshCw } from 'lucide-react';
import type { DateRange } from 'react-day-picker';
import { Button } from '@/shared/shadcn/button';
import { Calendar } from '@/shared/shadcn/calendar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/shadcn/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/shadcn/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import type { LoanProvider } from '@/shared/gebeya/lib/types';
import { cn } from '@/shared/gebeya/lib/utils';
import type { UpdateFilters } from '../hooks/use-report-filters';
import { reportKeys } from '../hooks/use-reports';
import { downloadWorkbook } from '../lib/export-workbook';
import {
  REPORT_TABS,
  TAB_EXPORT_SHEETS,
  TIMEFRAMES,
  rangeLabel,
  type ReportFilters,
  type Timeframe,
} from '../lib/report-filters';

const toDay = (date: Date) => format(date, 'yyyy-MM-dd');

/**
 * The days being picked. It mounts each time the calendar opens, so it starts
 * from the range in use; nothing reloads until Apply.
 */
function RangeEditor({
  initial,
  onApply,
  onClear,
}: {
  initial?: DateRange;
  onApply: (range: { from: Date; to: Date }) => void;
  onClear?: () => void;
}) {
  const tr = useTranslations('reports.reportToolbar');
  const [draft, setDraft] = useState<DateRange | undefined>(initial);
  return (
    <>
      <Calendar
        autoFocus
        mode="range"
        defaultMonth={draft?.from}
        selected={draft}
        onSelect={setDraft}
        numberOfMonths={2}
      />
      <div className="flex items-center justify-between gap-3 border-t p-3">
        <span className="text-sm text-muted-foreground">
          {draft?.from
            ? rangeLabel(toDay(draft.from), draft.to ? toDay(draft.to) : undefined)
            : tr('pickTheFirstAnd')}
        </span>
        <div className="flex gap-2">
          {onClear ? (
            <Button variant="ghost" size="sm" onClick={onClear}>
              {tr('clear')}
            </Button>
          ) : null}
          <Button
            size="sm"
            disabled={!draft?.from}
            onClick={() => draft?.from && onApply({ from: draft.from, to: draft.to ?? draft.from })}
          >
            {tr('apply')}
          </Button>
        </div>
      </div>
    </>
  );
}

/** A custom range, applied only with Apply (picking the days alone reloads nothing). */
function DateRangePicker({
  filters,
  update,
  open,
  onOpenChange,
}: {
  filters: ReportFilters;
  update: UpdateFilters;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const tr = useTranslations('reports.reportToolbar');
  const applied: DateRange | undefined =
    filters.timeframe === 'custom' && filters.from
      ? { from: parseISO(filters.from), to: parseISO(filters.to ?? filters.from) }
      : undefined;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn(
            'w-[250px] justify-start text-left font-normal',
            !applied && 'text-muted-foreground',
          )}
        >
          <CalendarIcon className="mr-2 h-4 w-4" />
          {applied ? rangeLabel(filters.from!, filters.to) : tr('pickADateRange')}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="end">
        <RangeEditor
          initial={applied}
          onApply={({ from, to }) => {
            update({ timeframe: 'custom', from: toDay(from), to: toDay(to) });
            onOpenChange(false);
          }}
          onClear={
            applied
              ? () => {
                  update({ timeframe: 'overall', from: undefined, to: undefined });
                  onOpenChange(false);
                }
              : undefined
          }
        />
      </PopoverContent>
    </Popover>
  );
}

function RefreshButton() {
  const tr = useTranslations('reports.reportToolbar');
  const client = useQueryClient();
  const fetching = useIsFetching({ queryKey: reportKeys.all }) > 0;
  return (
    <Button
      variant="outline"
      size="icon"
      aria-label={tr('refreshReports')}
      title={tr('refreshReports')}
      onClick={() => void client.invalidateQueries({ queryKey: reportKeys.all })}
    >
      <RefreshCw className={cn('h-4 w-4', fetching && 'animate-spin')} />
    </Button>
  );
}

function ExportMenu({ filters }: { filters: ReportFilters }) {
  const tr = useTranslations('reports.reportToolbar');
  const tf = useTranslations('reports.filters');
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const sheets = TAB_EXPORT_SHEETS[filters.tab];
  const tabLabel = REPORT_TABS.some((t) => t.id === filters.tab) ? tf(`tab.${filters.tab}`) : '';

  async function run(tabSheets?: string[]) {
    setBusy(true);
    try {
      await downloadWorkbook(filters, tabSheets, tr('couldNotGenerateExcel'));
    } catch (error) {
      toast({
        title: tr('exportFailed'),
        description: error instanceof Error ? error.message : tr('couldNotGenerateThe'),
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" disabled={busy}>
          {busy ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-2 h-4 w-4" />
          )}
          {busy ? tr('exporting') : tr('excel')}
          <ChevronDown className="ml-2 h-4 w-4 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem disabled={!sheets} onSelect={() => void run(sheets)}>
          {tr('exportThisTab', { tabLabel })}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void run()}>{tr('exportAllReports')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Period, provider, refresh and export controls of the reports screen. */
export function ReportToolbar({
  filters,
  update,
  providers,
  canViewAllProviders,
}: {
  filters: ReportFilters;
  update: UpdateFilters;
  providers: LoanProvider[];
  canViewAllProviders: boolean;
}) {
  const tr = useTranslations('reports.reportToolbar');
  const tf = useTranslations('reports.filters');
  const [rangeOpen, setRangeOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={filters.timeframe}
        onValueChange={(value) => {
          // "Custom Range" opens the calendar; the range applies from there.
          if (value === 'custom') setTimeout(() => setRangeOpen(true), 0);
          else update({ timeframe: value as Timeframe, from: undefined, to: undefined });
        }}
      >
        <SelectTrigger className="w-[160px]" aria-label={tr('period')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TIMEFRAMES.map((t) => (
            <SelectItem key={t.value} value={t.value}>
              {tf(`timeframe.${t.value}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <DateRangePicker
        filters={filters}
        update={update}
        open={rangeOpen}
        onOpenChange={setRangeOpen}
      />
      {canViewAllProviders ? (
        <Select value={filters.providerId} onValueChange={(providerId) => update({ providerId })}>
          <SelectTrigger className="w-[180px]" aria-label={tr('provider')}>
            <SelectValue placeholder={tr('selectProvider')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr('allProviders')}</SelectItem>
            {providers.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <RefreshButton />
      <ExportMenu filters={filters} />
    </div>
  );
}
