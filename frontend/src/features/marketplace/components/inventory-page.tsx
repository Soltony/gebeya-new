'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/shared/shadcn/badge';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent } from '@/shared/shadcn/card';
import { Checkbox } from '@/shared/shadcn/checkbox';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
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
import {
  useMerchantOptions,
  useStockLevels,
  useStockLocations,
  useStockMovements,
} from '../hooks/use-stock';
import { MOVEMENT_LABELS, signed } from '../lib/stock';
import type { StockFilters } from '../types';

const ALL = 'ALL';

interface InventoryPageProps {
  itemId?: string;
  tab?: 'stock' | 'history';
  lowOnly?: boolean;
}

/**
 * Stock across items: what is on hand, held for open orders and available at
 * each location, and the history of every change.
 */
export function InventoryPage({ itemId, tab = 'stock', lowOnly = false }: InventoryPageProps) {
  const { currentUser } = useAuth();
  const isMerchantUser = !!currentUser?.merchantId;

  const [filters, setFilters] = useState<StockFilters>({ itemId, lowOnly });
  const [search, setSearch] = useState('');

  const merchants = useMerchantOptions(!isMerchantUser);
  const locations = useStockLocations();
  const levels = useStockLevels(filters);
  const movements = useStockMovements({ ...filters, lowOnly: undefined, take: 200 });

  const query = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      (levels.data ?? []).filter(
        (l) =>
          !query ||
          l.itemName.toLowerCase().includes(query) ||
          l.label.toLowerCase().includes(query),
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

  const totals = rows.reduce(
    (t, l) => ({
      onHand: t.onHand + l.quantityOnHand,
      reserved: t.reserved + l.reservedQuantity,
      available: t.available + l.available,
      low: t.low + (l.trackInventory && l.low ? 1 : 0),
    }),
    { onHand: 0, reserved: 0, available: 0, low: 0 },
  );

  const itemName =
    filters.itemId &&
    (levels.data?.find((l) => l.itemId === filters.itemId)?.itemName ??
      movements.data?.find((m) => m.itemId === filters.itemId)?.itemName);

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Inventory</h2>
        <p className="text-muted-foreground">
          Stock on hand, held for open orders and available, per item, attribute combination and
          location. Counts are entered on each item&apos;s page.
        </p>
      </div>

      <Card>
        <CardContent className="pt-6 flex flex-wrap items-end gap-4">
          <div className="w-64">
            <Label className="text-xs text-muted-foreground">Search</Label>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Item or attribute"
            />
          </div>
          {!isMerchantUser && (
            <div className="w-56">
              <Label className="text-xs text-muted-foreground">Merchant</Label>
              <Select
                value={filters.merchantId ?? ALL}
                onValueChange={(v) =>
                  setFilters((f) => ({ ...f, merchantId: v === ALL ? undefined : v }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All merchants</SelectItem>
                  {(merchants.data ?? []).map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="w-56">
            <Label className="text-xs text-muted-foreground">Location</Label>
            <Select
              value={filters.locationId ?? ALL}
              onValueChange={(v) =>
                setFilters((f) => ({ ...f, locationId: v === ALL ? undefined : v }))
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All locations</SelectItem>
                {(locations.data ?? []).map((loc) => (
                  <SelectItem key={loc.id} value={loc.id}>
                    {loc.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center gap-2 text-sm pb-2 cursor-pointer">
            <Checkbox
              checked={!!filters.lowOnly}
              onCheckedChange={(checked) => setFilters((f) => ({ ...f, lowOnly: !!checked }))}
            />
            Low stock only
          </label>
          {filters.itemId && (
            <Button
              variant="outline"
              size="sm"
              className="mb-1"
              onClick={() => setFilters((f) => ({ ...f, itemId: undefined }))}
            >
              Item: {itemName || 'selected'} ×
            </Button>
          )}
        </CardContent>
      </Card>

      <Tabs defaultValue={tab}>
        <TabsList>
          <TabsTrigger value="stock">Stock</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>

        <TabsContent value="stock">
          <Card>
            <CardContent className="pt-6">
              <p className="text-sm text-muted-foreground mb-3">
                {rows.length} rows · {totals.onHand} on hand · {totals.reserved} reserved ·{' '}
                {totals.available} available
                {totals.low > 0 ? ` · ${totals.low} low` : ''}
              </p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead>Combination</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead className="text-right">On hand</TableHead>
                    <TableHead className="text-right">Reserved</TableHead>
                    <TableHead className="text-right">Available</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="font-medium">
                        <Link
                          href={`/admin/merchants/items/${l.itemId}#stock`}
                          className="hover:underline"
                        >
                          {l.itemName}
                        </Link>
                        {!isMerchantUser && (
                          <div className="text-xs text-muted-foreground">{l.merchantName}</div>
                        )}
                      </TableCell>
                      <TableCell>{l.label || '—'}</TableCell>
                      <TableCell>
                        {l.locationName}
                        {l.locationStatus !== 'ACTIVE' ? ' (inactive)' : ''}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{l.quantityOnHand}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {l.reservedQuantity}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-medium">
                        {l.available}
                      </TableCell>
                      <TableCell className="space-x-1 whitespace-nowrap">
                        {l.outdated && <Badge variant="outline">Removed values</Badge>}
                        {!l.trackInventory && <Badge variant="outline">Not tracked</Badge>}
                        {l.trackInventory && l.low && (
                          <Badge
                            variant="outline"
                            className={
                              l.available === 0
                                ? 'bg-red-50 text-red-700 border-red-300'
                                : 'bg-amber-50 text-amber-700 border-amber-300'
                            }
                          >
                            {l.available === 0 ? 'Out' : 'Low'}
                          </Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!levels.isLoading && rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center text-muted-foreground py-6">
                        No stock recorded{filters.lowOnly ? ' at or below an alert level' : ''}.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="history">
          <Card>
            <CardContent className="pt-6">
              <p className="text-sm text-muted-foreground mb-3">
                The latest 200 changes, newest first.
              </p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Item</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Change</TableHead>
                    <TableHead className="text-right">On hand</TableHead>
                    <TableHead className="text-right">Reserved</TableHead>
                    <TableHead>Reason / order</TableHead>
                    <TableHead>By</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="whitespace-nowrap text-xs">
                        {new Date(m.createdAt).toLocaleString()}
                      </TableCell>
                      <TableCell>
                        <span className="font-medium">{m.itemName}</span>
                        {m.combinationLabel && (
                          <div className="text-xs text-muted-foreground">{m.combinationLabel}</div>
                        )}
                      </TableCell>
                      <TableCell>{m.locationName}</TableCell>
                      <TableCell>{MOVEMENT_LABELS[m.type] ?? m.type}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {signed(m.onHandChange)}
                        <span className="text-muted-foreground"> → {m.onHandAfter}</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {signed(m.reservedChange)}
                        <span className="text-muted-foreground"> → {m.reservedAfter}</span>
                      </TableCell>
                      <TableCell className="text-xs">
                        {m.reason}
                        {m.orderId && (
                          <div className="text-muted-foreground">
                            Order {m.orderId.slice(0, 8)}…
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {m.actorName ?? (m.orderId ? 'Customer order' : '—')}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!movements.isLoading && history.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center text-muted-foreground py-6">
                        No stock changes yet.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
