'use client';

import { type ReactNode, type Ref, useImperativeHandle, useMemo, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/shared/shadcn/badge';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { cn } from '@/shared/gebeya/lib/utils';
import { useSaveStock, useStockLevels, useStockLocations } from '../hooks/use-stock';
import { listCombinations, STOCK_REASONS } from '../lib/stock';
import type { StockAttribute, StockLevel } from '../types';

export interface ItemStockCardHandle {
  /** Saves pending stock edits, if any. Throws with a message the user can act on. */
  saveIfChanged(): Promise<boolean>;
}

interface ItemStockCardProps {
  itemId: string;
  /** The item's merchant as saved (stock stays with it while a change is pending). */
  merchantId: string;
  /** Saved attributes and values: only they have ids stock can be held against. */
  attributes: StockAttribute[];
  trackInventory: boolean;
  lowStockThreshold: number | null;
  /** Attribute values typed on the page that are not saved yet. */
  hasUnapprovedValues: boolean;
  ref?: Ref<ItemStockCardHandle>;
}

const slotOf = (locationId: string, key: string) => `${locationId}#${key}`;

/** [locationId, combination key]; location ids never contain '#'. */
function splitSlot(slot: string): [string, string] {
  const hash = slot.indexOf('#');
  return [slot.slice(0, hash), slot.slice(hash + 1)];
}

const isCount = (value: string) => /^\d*$/.test(value.trim());
const countOf = (value: string) => Number(value.trim() || 0);

/**
 * An item's stock as a grid: every attribute combination by every location
 * the item's merchant can use. Counts are saved straight away; they are not
 * part of the item's approval. Each save is recorded in the stock history.
 */
export function ItemStockCard({
  itemId,
  merchantId,
  attributes,
  trackInventory,
  lowStockThreshold,
  hasUnapprovedValues,
  ref,
}: ItemStockCardProps) {
  const { toast } = useToast();
  const levelsQuery = useStockLevels({ itemId });
  const locationsQuery = useStockLocations();
  const saveStock = useSaveStock();

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [removals, setRemovals] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState(STOCK_REASONS[0]!);
  const [savedThreshold, setSavedThreshold] = useState(
    lowStockThreshold === null ? '' : String(lowStockThreshold),
  );
  const [threshold, setThreshold] = useState(savedThreshold);

  const levels = useMemo(() => levelsQuery.data ?? [], [levelsQuery.data]);
  const combinations = useMemo(() => listCombinations(attributes), [attributes]);

  const current = useMemo(() => {
    const bySlot = new Map<string, StockLevel>();
    for (const level of levels) {
      if (!level.outdated) bySlot.set(slotOf(level.locationId, level.combinationKey), level);
    }
    return bySlot;
  }, [levels]);
  const outdated = useMemo(() => levels.filter((l) => l.outdated), [levels]);

  // The merchant's active locations and the bank's shared ones, plus any that
  // already hold this item's stock.
  const locations = useMemo(() => {
    const used = new Set(levels.map((l) => l.locationId));
    return (locationsQuery.data ?? []).filter(
      (loc) =>
        used.has(loc.id) ||
        (loc.status === 'ACTIVE' && (!loc.merchantId || loc.merchantId === merchantId)),
    );
  }, [locationsQuery.data, levels, merchantId]);

  const thresholdChanged = threshold.trim() !== savedThreshold;

  // Edited cells that differ from what is stored (or are not a valid count).
  const changed = useMemo(
    () =>
      Object.entries(drafts).filter(
        ([slot, value]) =>
          !isCount(value) || countOf(value) !== (current.get(slot)?.quantityOnHand ?? 0),
      ),
    [drafts, current],
  );
  const dirty = changed.length > 0 || removals.size > 0 || thresholdChanged;

  const onHandOf = (slot: string) => {
    const draft = drafts[slot];
    if (draft !== undefined && isCount(draft)) return countOf(draft);
    return current.get(slot)?.quantityOnHand ?? 0;
  };

  function describe(slot: string) {
    const [locationId, key] = splitSlot(slot);
    const label = combinations?.find((c) => c.key === key)?.label;
    const location = locations.find((l) => l.id === locationId)?.name ?? 'a location';
    return label ? `${label} at ${location}` : location;
  }

  function problem(): string | null {
    for (const [slot, value] of changed) {
      if (!isCount(value))
        return `${describe(slot)}: quantity must be a whole number of 0 or more.`;
      const reserved = current.get(slot)?.reservedQuantity ?? 0;
      if (countOf(value) < reserved) {
        return `${describe(slot)}: ${reserved} are reserved for open orders, so on hand cannot be less.`;
      }
    }
    if (thresholdChanged && !isCount(threshold)) {
      return 'The low-stock alert must be a whole number of 0 or more, or empty for none.';
    }
    return null;
  }

  async function save(): Promise<boolean> {
    if (!dirty) return false;
    const issue = problem();
    if (issue) throw new Error(issue);
    const comboByKey = new Map((combinations ?? []).map((c) => [c.key, c]));
    await saveStock.mutateAsync({
      itemId,
      reason,
      counts: changed.map(([slot, value]) => {
        const [locationId, key] = splitSlot(slot);
        return {
          locationId,
          optionValueIds: comboByKey.get(key)?.optionValueIds ?? [],
          quantityOnHand: countOf(value),
        };
      }),
      remove: [...removals],
      ...(thresholdChanged
        ? { lowStockThreshold: threshold.trim() === '' ? null : countOf(threshold) }
        : {}),
    });
    setDrafts({});
    setRemovals(new Set());
    setSavedThreshold(threshold.trim());
    return true;
  }

  useImperativeHandle(ref, () => ({ saveIfChanged: save }));

  async function handleSaveClick() {
    try {
      if (await save()) toast({ title: 'Stock saved' });
    } catch (e) {
      toast({
        title: 'Stock not saved',
        description: e instanceof Error ? e.message : 'Please try again.',
        variant: 'destructive',
      });
    }
  }

  const attributeColumns = attributes.filter((a) => a.values.length > 0);
  const anyReserved = levels.some((l) => !l.outdated && l.reservedQuantity > 0);
  const multiLocation = locations.length > 1;
  const alertAt = trackInventory && savedThreshold !== '' ? countOf(savedThreshold) : null;
  const editedSlots = new Set(changed.map(([slot]) => slot));
  const unsaved = changed.length + removals.size + (thresholdChanged ? 1 : 0);

  // Totals across the grid, with unsaved edits applied.
  const totals = { onHand: 0, reserved: 0, available: 0 };
  for (const combo of combinations ?? []) {
    for (const loc of locations) {
      const slot = slotOf(loc.id, combo.key);
      const reserved = current.get(slot)?.reservedQuantity ?? 0;
      totals.onHand += onHandOf(slot);
      totals.reserved += reserved;
      totals.available += Math.max(0, onHandOf(slot) - reserved);
    }
  }

  const loading = levelsQuery.isLoading || locationsQuery.isLoading;

  return (
    <Card id="stock" className="scroll-mt-20">
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="text-base">Stock</CardTitle>
          <CardDescription>
            Units on hand at each location. Saved when you press Save stock; not part of the
            item&apos;s approval.
          </CardDescription>
        </div>
        <Badge
          variant="outline"
          className={cn(
            'shrink-0',
            trackInventory
              ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
              : 'text-muted-foreground',
          )}
        >
          {trackInventory ? 'Tracking on' : 'Tracking off'}
        </Badge>
      </CardHeader>

      <CardContent className="space-y-4">
        {!trackInventory && (
          <Notice>
            Orders do not use these counts yet. Once they are right, turn on Track stock under
            Ordering (needs approval).
          </Notice>
        )}
        {hasUnapprovedValues && (
          <Notice>
            New or renamed attribute values get a row here once this change is approved.
          </Notice>
        )}

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading stock…</p>
        ) : locations.length === 0 ? (
          <Notice>
            This merchant has no stock locations yet. Add one under Merchants › Location.
          </Notice>
        ) : combinations === null ? (
          <Notice>This item has too many attribute combinations to show as a grid.</Notice>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {combinations.length} {combinations.length === 1 ? 'row' : 'rows'} ·{' '}
              <span className="font-medium text-foreground">{totals.onHand}</span> on hand
              {anyReserved && (
                <>
                  {' '}
                  · {totals.reserved} reserved for open orders ·{' '}
                  <span className="font-medium text-foreground">{totals.available}</span> available
                </>
              )}
            </p>
            <div className="inline-block max-h-[28rem] max-w-full overflow-auto rounded-md border align-top">
              <table className="text-sm">
                <thead className="sticky top-0 z-10 bg-muted">
                  <tr>
                    {attributeColumns.length > 0 ? (
                      attributeColumns.map((a) => (
                        <th key={a.id} className="min-w-[9rem] px-3 py-2 text-left font-medium">
                          {a.name}
                        </th>
                      ))
                    ) : (
                      <th className="min-w-[9rem] px-3 py-2 text-left font-medium">Item</th>
                    )}
                    {locations.map((loc) => (
                      <th
                        key={loc.id}
                        className="w-32 whitespace-nowrap px-3 py-2 text-right font-medium"
                      >
                        {loc.name}
                        {loc.status !== 'ACTIVE' && (
                          <span className="font-normal text-muted-foreground"> (inactive)</span>
                        )}
                      </th>
                    ))}
                    {multiLocation && (
                      <th className="w-24 px-3 py-2 text-right font-medium">Total</th>
                    )}
                    {anyReserved && (
                      <>
                        <th className="w-24 px-3 py-2 text-right font-medium">Reserved</th>
                        <th className="w-24 px-3 py-2 text-right font-medium">Available</th>
                      </>
                    )}
                    {alertAt !== null && <th className="w-20 px-3 py-2" />}
                  </tr>
                </thead>
                <tbody>
                  {combinations.map((combo) => {
                    const slots = locations.map((loc) => slotOf(loc.id, combo.key));
                    const onHand = slots.reduce((sum, slot) => sum + onHandOf(slot), 0);
                    const reserved = slots.reduce(
                      (sum, slot) => sum + (current.get(slot)?.reservedQuantity ?? 0),
                      0,
                    );
                    const available = slots.reduce(
                      (sum, slot) =>
                        sum +
                        Math.max(0, onHandOf(slot) - (current.get(slot)?.reservedQuantity ?? 0)),
                      0,
                    );
                    return (
                      <tr key={combo.key} className="border-t hover:bg-muted/30">
                        {attributeColumns.length > 0 ? (
                          combo.values.map((value, i) => (
                            <td key={i} className="whitespace-nowrap px-3 py-1.5">
                              {value}
                            </td>
                          ))
                        ) : (
                          <td className="px-3 py-1.5">All units</td>
                        )}
                        {locations.map((loc) => {
                          const slot = slotOf(loc.id, combo.key);
                          const level = current.get(slot);
                          return (
                            <td key={loc.id} className="px-3 py-1.5 text-right">
                              <Input
                                type="number"
                                min="0"
                                inputMode="numeric"
                                aria-label={`${combo.label || 'Stock'} at ${loc.name}`}
                                placeholder="0"
                                className={cn(
                                  'ml-auto h-8 w-24 text-right tabular-nums',
                                  editedSlots.has(slot) && 'border-amber-400 bg-amber-50',
                                )}
                                value={drafts[slot] ?? (level ? String(level.quantityOnHand) : '')}
                                onChange={(e) =>
                                  setDrafts((d) => ({ ...d, [slot]: e.target.value }))
                                }
                              />
                            </td>
                          );
                        })}
                        {multiLocation && (
                          <td className="px-3 py-1.5 text-right tabular-nums">{onHand}</td>
                        )}
                        {anyReserved && (
                          <>
                            <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">
                              {reserved || ''}
                            </td>
                            <td className="px-3 py-1.5 text-right font-medium tabular-nums">
                              {available}
                            </td>
                          </>
                        )}
                        {alertAt !== null && (
                          <td className="px-3 py-1.5 text-right">
                            {available <= alertAt && (
                              <Badge
                                variant="outline"
                                className={
                                  available === 0
                                    ? 'border-red-300 bg-red-50 text-red-700'
                                    : 'border-amber-300 bg-amber-50 text-amber-700'
                                }
                              >
                                {available === 0 ? 'Out' : 'Low'}
                              </Badge>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {outdated.length > 0 && (
          <div className="rounded-md border border-dashed p-3">
            <p className="text-sm font-medium">Stock for attribute values that no longer exist</p>
            <p className="mb-2 text-xs text-muted-foreground">
              Move the count to the right row above, then remove these. A row still reserved for
              open orders can be removed once those orders are delivered or cancelled.
            </p>
            <ul className="divide-y">
              {outdated.map((level) => {
                const marked = removals.has(level.id);
                return (
                  <li key={level.id} className="flex items-center gap-3 py-1.5 text-sm">
                    <span className={cn('flex-1', marked && 'text-muted-foreground line-through')}>
                      {level.label || 'Without attributes'} · {level.locationName}:{' '}
                      {level.quantityOnHand} on hand
                      {level.reservedQuantity > 0 ? `, ${level.reservedQuantity} reserved` : ''}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={level.reservedQuantity > 0}
                      onClick={() =>
                        setRemovals((prev) => {
                          const next = new Set(prev);
                          if (marked) next.delete(level.id);
                          else next.add(level.id);
                          return next;
                        })
                      }
                    >
                      {marked ? 'Undo' : 'Remove'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-end gap-3 border-t pt-4">
          <div className="w-52 space-y-1.5">
            <Label className="text-xs text-muted-foreground">Reason for this change</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STOCK_REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="w-44 space-y-1.5">
            <Label htmlFor="low-stock-alert" className="text-xs text-muted-foreground">
              Low-stock alert at
            </Label>
            <Input
              id="low-stock-alert"
              type="number"
              min="0"
              inputMode="numeric"
              className="h-9"
              value={threshold}
              placeholder="Off"
              onChange={(e) => setThreshold(e.target.value)}
            />
          </div>
          <div className="ml-auto flex items-center gap-4">
            <Link
              href={`/admin/merchants/inventory?itemId=${encodeURIComponent(itemId)}&tab=history`}
              className="text-sm text-muted-foreground hover:text-foreground hover:underline"
            >
              Stock history
            </Link>
            {unsaved > 0 && (
              <span className="text-sm text-amber-700">
                {unsaved} unsaved {unsaved === 1 ? 'change' : 'changes'}
              </span>
            )}
            <Button onClick={handleSaveClick} disabled={!dirty || saveStock.isPending}>
              {saveStock.isPending ? 'Saving…' : 'Save stock'}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-md border border-dashed bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
      {children}
    </p>
  );
}
