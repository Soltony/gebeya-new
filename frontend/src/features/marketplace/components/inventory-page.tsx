'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Fragment, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Badge } from '@/shared/shadcn/badge';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent } from '@/shared/shadcn/card';
import { Checkbox } from '@/shared/shadcn/checkbox';
import { Input } from '@/shared/shadcn/input';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { useAuth } from '@/shared/gebeya/hooks/use-auth';
import { cn } from '@/shared/gebeya/lib/utils';
import {
  useMerchantOptions,
  useStockLevels,
  useStockLocations,
  useStockMovements,
} from '../hooks/use-stock';
import { movementLabel, signed, stockReasonLabel } from '../lib/stock';
import type { StockFilters, StockLevel, StockMovementType } from '../types';
import { formatDate } from '@/shared/lib/format';

const ALL = 'ALL';

interface InventoryPageProps {
  itemId?: string;
  tab?: 'stock' | 'history';
  lowOnly?: boolean;
}

/** One item's stock rows with its totals. */
interface ItemStock {
  itemId: string;
  itemName: string;
  merchantName: string;
  trackInventory: boolean;
  levels: StockLevel[];
  combinations: number;
  onHand: number;
  reserved: number;
  available: number;
  low: number;
  out: number;
}

function groupByItem(levels: readonly StockLevel[]): ItemStock[] {
  const groups = new Map<string, ItemStock>();
  for (const level of levels) {
    const group = groups.get(level.itemId) ?? {
      itemId: level.itemId,
      itemName: level.itemName,
      merchantName: level.merchantName,
      trackInventory: level.trackInventory,
      levels: [],
      combinations: 0,
      onHand: 0,
      reserved: 0,
      available: 0,
      low: 0,
      out: 0,
    };
    group.levels.push(level);
    group.onHand += level.quantityOnHand;
    group.reserved += level.reservedQuantity;
    group.available += level.available;
    if (level.trackInventory && level.low) {
      if (level.available === 0) group.out++;
      else group.low++;
    }
    groups.set(level.itemId, group);
  }
  for (const group of groups.values()) {
    group.combinations = new Set(group.levels.map((l) => l.combinationKey)).size;
  }
  return [...groups.values()];
}

const EVENT_STYLES: Record<StockMovementType, string> = {
  ADJUST: 'border-slate-300 bg-slate-50 text-slate-700',
  RESERVE: 'border-blue-300 bg-blue-50 text-blue-700',
  RELEASE: 'border-slate-300 bg-white text-slate-600',
  COMMIT: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  REMOVE: 'border-red-300 bg-red-50 text-red-700',
};

/**
 * Stock across items: an overview per item that opens into its attribute
 * combinations by location, and the history of every change.
 */
export function InventoryPage({ itemId, tab = 'stock', lowOnly = false }: InventoryPageProps) {
  const locale = useLocale();
  const tr = useTranslations('marketplace.inventoryPage');
  const tStock = useTranslations('marketplace.stock');
  const { currentUser } = useAuth();
  const isMerchantUser = !!currentUser?.merchantId;

  const [filters, setFilters] = useState<StockFilters>({ itemId, lowOnly });
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(itemId ? [itemId] : []));

  const merchants = useMerchantOptions(!isMerchantUser);
  const locations = useStockLocations();
  const levels = useStockLevels(filters);
  const movements = useStockMovements({ ...filters, lowOnly: undefined, take: 200 });

  const query = search.trim().toLowerCase();
  const items = useMemo(
    () =>
      groupByItem(levels.data ?? []).filter(
        (g) =>
          !query ||
          g.itemName.toLowerCase().includes(query) ||
          g.merchantName.toLowerCase().includes(query),
      ),
    [levels.data, query],
  );
  const history = useMemo(
    () =>
      (movements.data ?? []).filter(
        (m) =>
          !query ||
          m.itemName.toLowerCase().includes(query) ||
          m.combinationLabel.toLowerCase().includes(query),
      ),
    [movements.data, query],
  );

  const totals = items.reduce(
    (t, g) => ({
      tracked: t.tracked + (g.trackInventory ? 1 : 0),
      onHand: t.onHand + g.onHand,
      reserved: t.reserved + g.reserved,
      available: t.available + g.available,
      alerts: t.alerts + g.low + g.out,
    }),
    { tracked: 0, onHand: 0, reserved: 0, available: 0, alerts: 0 },
  );

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const filteredItemName =
    filters.itemId &&
    (levels.data?.find((l) => l.itemId === filters.itemId)?.itemName ??
      movements.data?.find((m) => m.itemId === filters.itemId)?.itemName);

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">{tr('inventory')}</h2>
        <p className="text-muted-foreground">{tr('stockPerItemAttribute')}</p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label={tr('itemsWithStock')}
          value={items.length}
          note={`${totals.tracked} tracking`}
        />
        <Stat label={tr('unitsOnHand')} value={totals.onHand} />
        <Stat
          label={tr('reservedForOrders')}
          value={totals.reserved}
          note={`${totals.available} available`}
        />
        <Stat
          label={tr('lowOrOut')}
          value={totals.alerts}
          tone={totals.alerts > 0 ? 'warn' : undefined}
          note={tr('trackedItemsAtTheir')}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={tr('searchItemOrMerchant')}
          className="h-9 w-64"
        />
        {!isMerchantUser && (
          <Select
            value={filters.merchantId ?? ALL}
            onValueChange={(v) =>
              setFilters((f) => ({ ...f, merchantId: v === ALL ? undefined : v }))
            }
          >
            <SelectTrigger className="h-9 w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{tr('allMerchants')}</SelectItem>
              {(merchants.data ?? []).map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select
          value={filters.locationId ?? ALL}
          onValueChange={(v) =>
            setFilters((f) => ({ ...f, locationId: v === ALL ? undefined : v }))
          }
        >
          <SelectTrigger className="h-9 w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{tr('allLocations')}</SelectItem>
            {(locations.data ?? []).map((loc) => (
              <SelectItem key={loc.id} value={loc.id}>
                {loc.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox
            checked={!!filters.lowOnly}
            onCheckedChange={(checked) => setFilters((f) => ({ ...f, lowOnly: !!checked }))}
          />
          {tr('lowStockOnly')}
        </label>
        {filters.itemId && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setFilters((f) => ({ ...f, itemId: undefined }))}
          >
            {tr('item', { filteredItemName: filteredItemName || tr('selectedWord') })}
          </Button>
        )}
      </div>

      <Tabs defaultValue={tab}>
        <TabsList>
          <TabsTrigger value="stock">{tr('stock')}</TabsTrigger>
          <TabsTrigger value="history">{tr('history')}</TabsTrigger>
        </TabsList>

        <TabsContent value="stock">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead>{tr('item2')}</TableHead>
                  <TableHead>{tr('tracking')}</TableHead>
                  <TableHead className="text-right">{tr('combinations')}</TableHead>
                  <TableHead className="text-right">{tr('onHand')}</TableHead>
                  <TableHead className="text-right">{tr('reserved')}</TableHead>
                  <TableHead className="text-right">{tr('available')}</TableHead>
                  <TableHead>{tr('alerts')}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((g) => {
                  const open = expanded.has(g.itemId);
                  return (
                    <Fragment key={g.itemId}>
                      <TableRow className="cursor-pointer" onClick={() => toggle(g.itemId)}>
                        <TableCell className="py-2 pr-0">
                          <span className="sr-only">
                            {open ? tr('hide') : tr('show')} {tr('rows')}
                          </span>
                          {open ? (
                            <ChevronDown className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-muted-foreground" />
                          )}
                        </TableCell>
                        <TableCell className="py-2">
                          <div className="font-medium">{g.itemName}</div>
                          {!isMerchantUser && (
                            <div className="text-xs text-muted-foreground">{g.merchantName}</div>
                          )}
                        </TableCell>
                        <TableCell className="py-2">
                          <Badge
                            variant="outline"
                            className={
                              g.trackInventory
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                : 'text-muted-foreground'
                            }
                          >
                            {g.trackInventory ? tr('on') : tr('off')}
                          </Badge>
                        </TableCell>
                        <TableCell className="py-2 text-right tabular-nums">
                          {g.combinations}
                        </TableCell>
                        <TableCell className="py-2 text-right tabular-nums">{g.onHand}</TableCell>
                        <TableCell className="py-2 text-right tabular-nums text-muted-foreground">
                          {g.reserved || '—'}
                        </TableCell>
                        <TableCell className="py-2 text-right font-medium tabular-nums">
                          {g.available}
                        </TableCell>
                        <TableCell className="space-x-1 py-2">
                          {g.out > 0 && (
                            <Badge
                              variant="outline"
                              className="border-red-300 bg-red-50 text-red-700"
                            >
                              {tr('out', { out: g.out })}
                            </Badge>
                          )}
                          {g.low > 0 && (
                            <Badge
                              variant="outline"
                              className="border-amber-300 bg-amber-50 text-amber-700"
                            >
                              {tr('low', { low: g.low })}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="py-2 text-right">
                          <Link
                            href={`/admin/merchants/items/${g.itemId}#stock`}
                            className="text-sm text-muted-foreground hover:text-foreground hover:underline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {tr('editStock')}
                          </Link>
                        </TableCell>
                      </TableRow>
                      {open && (
                        <TableRow className="hover:bg-transparent">
                          <TableCell colSpan={9} className="bg-muted/30 px-12 py-3">
                            <ItemBreakdown levels={g.levels} />
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
                {!levels.isLoading && items.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                      {filters.lowOnly ? tr('nothingIsAtOr') : tr('noStockRecordedYet')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="history">
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tr('when')}</TableHead>
                  <TableHead>{tr('item2')}</TableHead>
                  <TableHead>{tr('location')}</TableHead>
                  <TableHead>{tr('event')}</TableHead>
                  <TableHead className="text-right">{tr('onHand')}</TableHead>
                  <TableHead className="text-right">{tr('reserved')}</TableHead>
                  <TableHead>{tr('reason')}</TableHead>
                  <TableHead>{tr('by')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="whitespace-nowrap py-2 text-xs text-muted-foreground">
                      {formatDate(m.createdAt, locale, { dateStyle: 'medium', timeStyle: 'short' })}
                    </TableCell>
                    <TableCell className="py-2">
                      <div className="font-medium">{m.itemName}</div>
                      {m.combinationLabel && (
                        <div className="text-xs text-muted-foreground">{m.combinationLabel}</div>
                      )}
                    </TableCell>
                    <TableCell className="py-2">{m.locationName}</TableCell>
                    <TableCell className="py-2">
                      <Badge variant="outline" className={EVENT_STYLES[m.type]}>
                        {movementLabel(m.type, tStock)}
                      </Badge>
                    </TableCell>
                    <TableCell className="py-2 text-right tabular-nums">
                      <Change delta={m.onHandChange} after={m.onHandAfter} />
                    </TableCell>
                    <TableCell className="py-2 text-right tabular-nums">
                      <Change delta={m.reservedChange} after={m.reservedAfter} />
                    </TableCell>
                    <TableCell className="py-2 text-xs">
                      {m.reason && stockReasonLabel(m.reason, tStock)}
                      {m.orderId && (
                        <div className="text-muted-foreground">
                          {tr('order', { value: m.orderId.slice(0, 8) })}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="py-2 text-xs">
                      {m.actorName ?? (m.orderId ? tr('customerOrder') : '—')}
                    </TableCell>
                  </TableRow>
                ))}
                {!movements.isLoading && history.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                      {tr('noStockChangesYet')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            {history.length > 0 && (
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                {tr('theLatest200Changes')}
              </p>
            )}
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Stat({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: number;
  note?: string;
  tone?: 'warn';
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p
          className={cn(
            'mt-1 text-2xl font-semibold tabular-nums',
            tone === 'warn' && 'text-amber-600',
          )}
        >
          {value.toLocaleString()}
        </p>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </CardContent>
    </Card>
  );
}

/** "+3 → 15", or just "15" when nothing changed. */
function Change({ delta, after }: { delta: number; after: number }) {
  return (
    <>
      {delta !== 0 && (
        <span className={cn('mr-1', delta > 0 ? 'text-emerald-700' : 'text-red-700')}>
          {signed(delta)}
        </span>
      )}
      <span className={delta === 0 ? 'text-muted-foreground' : ''}>
        {delta !== 0 && '→ '}
        {after}
      </span>
    </>
  );
}

/**
 * One item's stock: a row per attribute combination, a column per location.
 * Cells show what is available; on hand follows when some of it is reserved.
 */
function ItemBreakdown({ levels }: { levels: readonly StockLevel[] }) {
  const tr = useTranslations('marketplace.inventoryPage');
  const tStock = useTranslations('marketplace.stock');
  const locations = [
    ...new Map(
      levels.map((l) => [l.locationId, { id: l.locationId, name: l.locationName }]),
    ).values(),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const attributeNames = levels.find((l) => !l.outdated)?.parts.map((p) => p.name) ?? [];

  const rows = new Map<string, { level: StockLevel; byLocation: Map<string, StockLevel> }>();
  for (const level of levels) {
    const row = rows.get(level.combinationKey) ?? { level, byLocation: new Map() };
    row.byLocation.set(level.locationId, level);
    rows.set(level.combinationKey, row);
  }
  const ordered = [...rows.values()].sort(
    (a, b) => Number(a.level.outdated) - Number(b.level.outdated),
  );

  return (
    <div className="inline-block max-w-full overflow-x-auto rounded-md border bg-background align-top">
      <table className="text-sm">
        <thead className="bg-muted/60">
          <tr>
            {attributeNames.length > 0 ? (
              attributeNames.map((name) => (
                <th key={name} className="min-w-[9rem] px-3 py-1.5 text-left font-medium">
                  {name}
                </th>
              ))
            ) : (
              <th className="px-3 py-1.5 text-left font-medium">{tr('item2')}</th>
            )}
            {locations.map((loc) => (
              <th
                key={loc.id}
                className="min-w-[7rem] whitespace-nowrap px-3 py-1.5 text-right font-medium"
              >
                {loc.name}
              </th>
            ))}
            {locations.length > 1 && (
              <th className="px-3 py-1.5 text-right font-medium">{tr('total')}</th>
            )}
          </tr>
        </thead>
        <tbody>
          {ordered.map(({ level, byLocation }) => {
            const total = [...byLocation.values()].reduce((sum, l) => sum + l.available, 0);
            return (
              <tr key={level.combinationKey} className="border-t">
                {level.outdated ? (
                  <td
                    colSpan={Math.max(attributeNames.length, 1)}
                    className="px-3 py-1.5 text-muted-foreground"
                  >
                    {level.label || tr('withoutAttributes')}{' '}
                    <Badge variant="outline" className="ml-1 text-[10px]">
                      {tr('removedValues')}
                    </Badge>
                  </td>
                ) : attributeNames.length > 0 ? (
                  level.parts.map((part) => (
                    <td key={part.name} className="whitespace-nowrap px-3 py-1.5">
                      {part.value}
                    </td>
                  ))
                ) : (
                  <td className="px-3 py-1.5">{tr('allUnits')}</td>
                )}
                {locations.map((loc) => {
                  const cell = byLocation.get(loc.id);
                  return (
                    <td key={loc.id} className="px-3 py-1.5 text-right tabular-nums">
                      {cell ? (
                        <span
                          className={cn(
                            cell.trackInventory &&
                              cell.low &&
                              (cell.available === 0
                                ? 'font-medium text-red-600'
                                : 'font-medium text-amber-600'),
                          )}
                        >
                          {cell.available}
                          {cell.reservedQuantity > 0 && (
                            <span className="ml-1 text-xs font-normal text-muted-foreground">
                              {tr('of', { quantityOnHand: cell.quantityOnHand })}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  );
                })}
                {locations.length > 1 && (
                  <td className="px-3 py-1.5 text-right font-medium tabular-nums">{total}</td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
