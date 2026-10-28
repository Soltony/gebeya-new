'use client';

import { type Ref, useImperativeHandle, useMemo, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/shared/shadcn/button';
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

  const header = (
    <div className="mb-2">
      <Label className="text-base font-semibold">Stock by attribute and location</Label>
      <p className="text-sm text-muted-foreground mt-1">
        Quantities on hand. Saved straight away; not part of the item&apos;s approval.
        {trackInventory
          ? ' Orders reserve from these counts and are refused when they run out.'
          : ' Track stock is off: orders do not use these counts until it is turned on.'}
      </p>
    </div>
  );

  if (levelsQuery.isLoading || locationsQuery.isLoading) {
    return (
      <div className="mt-8">
        {header}
        <p className="text-sm text-muted-foreground">Loading stock…</p>
      </div>
    );
  }

  return (
    <div className="mt-8" id="stock">
      {header}
      {hasUnapprovedValues && (
        <p className="text-sm text-muted-foreground mb-2">
          New or renamed attribute values get a row here once this change is approved.
        </p>
      )}
      {locations.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No stock locations available for this merchant. Create locations first.
        </p>
      )}
      {combinations === null && (
        <p className="text-sm text-muted-foreground">
          This item has too many attribute combinations to show as a grid.
        </p>
      )}

      {locations.length > 0 && combinations && (
        <div className="overflow-x-auto border rounded">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="text-left font-medium p-2">
                  {attributes.some((a) => a.values.length) ? 'Combination' : 'Item'}
                </th>
                {locations.map((loc) => (
                  <th key={loc.id} className="text-left font-medium p-2 whitespace-nowrap">
                    {loc.name}
                    {loc.status !== 'ACTIVE' ? ' (inactive)' : ''}
                  </th>
                ))}
                <th className="text-right font-medium p-2 whitespace-nowrap">On hand</th>
                <th className="text-right font-medium p-2">Available</th>
              </tr>
            </thead>
            <tbody>
              {combinations.map((combo) => {
                const slots = locations.map((loc) => slotOf(loc.id, combo.key));
                const onHand = slots.reduce((sum, slot) => sum + onHandOf(slot), 0);
                const available = slots.reduce(
                  (sum, slot) =>
                    sum + Math.max(0, onHandOf(slot) - (current.get(slot)?.reservedQuantity ?? 0)),
                  0,
                );
                const low =
                  trackInventory && savedThreshold !== '' && available <= countOf(savedThreshold);
                return (
                  <tr key={combo.key} className="border-t">
                    <td className="p-2">{combo.label || 'All units'}</td>
                    {locations.map((loc) => {
                      const slot = slotOf(loc.id, combo.key);
                      const level = current.get(slot);
                      return (
                        <td key={loc.id} className="p-2 align-top">
                          <Input
                            type="number"
                            min="0"
                            inputMode="numeric"
                            className="w-24"
                            aria-label={`${combo.label || 'Stock'} at ${loc.name}`}
                            placeholder="0"
                            value={drafts[slot] ?? (level ? String(level.quantityOnHand) : '')}
                            onChange={(e) => setDrafts((d) => ({ ...d, [slot]: e.target.value }))}
                          />
                          {level && level.reservedQuantity > 0 && (
                            <div className="text-xs text-muted-foreground mt-1">
                              {level.reservedQuantity} reserved
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className="p-2 text-right tabular-nums">{onHand}</td>
                    <td
                      className={`p-2 text-right tabular-nums ${low ? 'text-amber-600 font-medium' : ''}`}
                    >
                      {available}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {outdated.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-medium">Stock for attribute values that no longer exist</p>
          <p className="text-xs text-muted-foreground mb-2">
            Move the count to the right row above, then remove these. Rows still reserved for open
            orders can be removed once those orders are delivered or cancelled.
          </p>
          <ul className="space-y-1">
            {outdated.map((level) => {
              const marked = removals.has(level.id);
              return (
                <li key={level.id} className="flex items-center gap-3 text-sm">
                  <span className={marked ? 'line-through text-muted-foreground' : ''}>
                    {level.label || 'Without attributes'} at {level.locationName}:{' '}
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

      <div className="flex flex-wrap items-end gap-4 mt-4">
        <div className="w-56">
          <Label className="text-xs text-muted-foreground">Reason for this change</Label>
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger>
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
        <div className="w-56">
          <Label className="text-xs text-muted-foreground">
            Alert when available falls to (empty: off)
          </Label>
          <Input
            type="number"
            min="0"
            inputMode="numeric"
            value={threshold}
            placeholder="Off"
            onChange={(e) => setThreshold(e.target.value)}
          />
        </div>
        <Button
          variant="outline"
          onClick={handleSaveClick}
          disabled={!dirty || saveStock.isPending}
        >
          {saveStock.isPending ? 'Saving stock…' : 'Save stock'}
        </Button>
        <Link
          href={`/admin/merchants/inventory?itemId=${encodeURIComponent(itemId)}&tab=history`}
          className="text-sm underline text-muted-foreground"
        >
          Stock history
        </Link>
      </div>
    </div>
  );
}
