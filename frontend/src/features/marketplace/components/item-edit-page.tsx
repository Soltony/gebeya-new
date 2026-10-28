'use client';

/* Moved from gebeya/src/app/admin/merchants/items/[id]/page.tsx; imports adapted to AppCore. */
import { useState, useEffect, useCallback, useMemo, useRef, use } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/shared/shadcn/card';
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
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/shadcn/popover';
import { Checkbox } from '@/shared/shadcn/checkbox';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
type InventoryRow = {
  /** Ids of saved option values, at most one per attribute. */
  selectedValueIds: string[];
  locationId: string;
  quantity: string;
};

/** A saved option value: stock can only be recorded against these ids. */
type StockValue = { id: string; groupId: string; groupName: string; label: string };

/** The rows as /api/inventory takes them; it derives the combination key itself. */
function toStockPayload(rows: InventoryRow[]) {
  return rows.map((row) => ({
    locationId: row.locationId,
    optionValueIds: [...new Set(row.selectedValueIds)].sort(),
    quantityAvailable: row.quantity.trim() || '0',
  }));
}

/** The first problem with the stock rows, worded for the user, or null. */
function findStockProblem(rows: InventoryRow[]): string | null {
  const seen = new Map<string, number>();
  for (const [i, row] of rows.entries()) {
    const n = i + 1;
    if (row.selectedValueIds.length === 0 || !row.locationId) {
      return `Row ${n}: choose the attribute values and a location, or remove the row.`;
    }
    if (!/^\d*$/.test(row.quantity.trim())) {
      return `Row ${n}: quantity must be a whole number of 0 or more.`;
    }
    const slot = `${row.locationId}#${[...row.selectedValueIds].sort().join('|')}`;
    const earlier = seen.get(slot);
    if (earlier !== undefined) {
      return `Row ${n} has the same attribute values and location as row ${earlier}.`;
    }
    seen.set(slot, n);
  }
  return null;
}

export default function EditItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  useRequirePermission('merchants');
  const router = useRouter();
  const { toast } = useToast();
  const [merchants, setMerchants] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);

  const [merchantId, setMerchantId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [sellingOption, setSellingOption] = useState('BNPL_ONLY');
  const [imageUrl, setImageUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [requiresMerchantAvailabilityConfirmation, setRequiresMerchantAvailabilityConfirmation] =
    useState(false);

  // Determine if the selected merchant has BNPL enabled
  const selectedMerchant = merchants.find((m: any) => String(m.id) === String(merchantId));
  const isBnplEnabled = selectedMerchant?.bnplEnabled === true;

  const [attributes, setAttributes] = useState<
    { name: string; values: { id?: string; label: string; priceDelta: string }[] }[]
  >([]);

  // Inventory by attribute + location. Stock is recorded against the item's
  // saved option values: attributes edited on this page only get ids once the
  // change is approved, so until then they cannot hold stock.
  const [locations, setLocations] = useState<any[]>([]);
  const [stockValues, setStockValues] = useState<StockValue[]>([]);
  const [inventoryRows, setInventoryRows] = useState<InventoryRow[]>([]);
  // The stock as loaded or last saved, so an unchanged stock is not resent.
  const savedStock = useRef('[]');

  useEffect(() => {
    Promise.all([
      bffFetch('/api/merchants').then((r) => r.json()),
      bffFetch('/api/merchants/categories').then((r) => r.json()),
      bffFetch(`/api/shop/${id}`).then((r) => r.json()),
      bffFetch('/api/branches/locations').then((r) => r.json()),
      bffFetch(`/api/inventory?itemId=${id}`).then((r) => r.json()),
    ]).then(([m, c, item, locs, inventory]) => {
      setMerchants(Array.isArray(m) ? m : []);
      setCategories(c.filter?.((x: any) => x.status === 'ACTIVE') || []);
      const comboLevels: any[] = inventory?.combinationLevels || [];

      if (item && !item.error) {
        setMerchantId(item.merchantId || '');
        setCategoryId(item.categoryId || '');
        setName(item.name || '');
        setDescription(item.description || '');
        setPrice(item.price != null ? String(item.price) : '');
        setStatus(item.status || 'ACTIVE');
        setSellingOption(item.sellingOption || 'BNPL_ONLY');
        setRequiresMerchantAvailabilityConfirmation(
          !!item.requiresMerchantAvailabilityConfirmation,
        );
        // Force DIRECT_ONLY if the merchant does not have BNPL enabled
        const itemMerchant = (Array.isArray(m) ? m : []).find(
          (x: any) => String(x.id) === String(item.merchantId),
        );
        if (itemMerchant && !itemMerchant.bnplEnabled) {
          setSellingOption('DIRECT_ONLY');
        }
        setImageUrl(item.imageUrl || '');
        // Load existing images as previews
        if (item.imageUrl) {
          try {
            const parsed = JSON.parse(item.imageUrl);
            if (Array.isArray(parsed)) setImagePreviews(parsed);
            else setImagePreviews([item.imageUrl]);
          } catch {
            setImagePreviews(item.imageUrl ? [item.imageUrl] : []);
          }
        }
        setVideoUrl(item.videoUrl || '');

        // Build attributes from option groups, preserving IDs
        const loadedAttrs: typeof attributes = [];
        if (item.optionGroups?.length) {
          for (const g of item.optionGroups) {
            loadedAttrs.push({
              name: g.name,
              values:
                g.values?.map((v: any) => ({
                  id: v.id,
                  label: v.label,
                  priceDelta: String(v.priceDelta || 0),
                })) || [],
            });
          }
        }
        setAttributes(loadedAttrs);

        // Offer the active locations of the item's merchant and the shared
        // ones, plus any location already holding this item's stock.
        const stockedLocationIds = new Set(comboLevels.map((lvl) => lvl.locationId));
        setLocations(
          (Array.isArray(locs) ? locs : []).filter(
            (x: any) =>
              stockedLocationIds.has(x.id) ||
              (x.status === 'ACTIVE' && (!x.merchantId || x.merchantId === item.merchantId)),
          ),
        );

        const values: StockValue[] = (item.optionGroups || []).flatMap((g: any) =>
          (g.values || []).map((v: any) => ({
            id: v.id,
            groupId: g.id,
            groupName: g.name,
            label: v.label,
          })),
        );
        setStockValues(values);

        // Rows keep only the values that still exist; a row left with none
        // was for removed values and is dropped at the next stock save.
        const known = new Set(values.map((v) => v.id));
        const rows: InventoryRow[] = comboLevels
          .map((lvl) => {
            let ids: unknown = [];
            try {
              ids = JSON.parse(lvl.optionValueIds || '[]');
            } catch {
              /* unreadable ids: treat as none */
            }
            return {
              selectedValueIds: (Array.isArray(ids) ? ids : []).filter((x) => known.has(x)),
              locationId: lvl.locationId,
              quantity: String(lvl.quantityAvailable || 0),
            };
          })
          .filter((row) => row.selectedValueIds.length > 0);
        setInventoryRows(rows);
        savedStock.current = JSON.stringify(toStockPayload(rows));
      }
      setFetching(false);
    });
  }, [id]);

  const addAttribute = () => {
    setAttributes([...attributes, { name: '', values: [{ label: '', priceDelta: '0' }] }]);
  };

  // Attribute values typed on this page that are not saved yet.
  const hasUnapprovedValues = useMemo(() => {
    const saved = new Set(stockValues.map((v) => `${v.groupName.trim()}#${v.label.trim()}`));
    return attributes.some(
      (a) =>
        a.name.trim() &&
        a.values.some((v) => v.label.trim() && !saved.has(`${a.name.trim()}#${v.label.trim()}`)),
    );
  }, [attributes, stockValues]);

  const hasStockValues = stockValues.length > 0;
  const hasLocations = locations.length > 0;

  const addInventoryRow = useCallback(() => {
    setInventoryRows((prev) => [...prev, { selectedValueIds: [], locationId: '', quantity: '0' }]);
  }, []);

  const removeInventoryRow = useCallback((idx: number) => {
    setInventoryRows((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  const updateInventoryRow = useCallback((idx: number, field: keyof InventoryRow, value: any) => {
    setInventoryRows((prev) => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx]!, [field]: value };
      return copy;
    });
  }, []);

  const toggleInventoryValue = useCallback(
    (rowIdx: number, valueId: string) => {
      const value = stockValues.find((v) => v.id === valueId);
      if (!value) return;

      setInventoryRows((prev) => {
        const copy = [...prev];
        const row = { ...copy[rowIdx]! };
        const currentIds = [...row.selectedValueIds];

        if (currentIds.includes(valueId)) {
          row.selectedValueIds = currentIds.filter((x) => x !== valueId);
        } else {
          // One value per attribute: checking a value unchecks the rest of its group.
          const sameGroupIds = stockValues
            .filter((v) => v.groupId === value.groupId)
            .map((v) => v.id);
          row.selectedValueIds = [...currentIds.filter((x) => !sameGroupIds.includes(x)), valueId];
        }

        copy[rowIdx] = row;
        return copy;
      });
    },
    [stockValues],
  );

  const getComboLabel = useCallback(
    (selectedIds: string[]) => {
      if (selectedIds.length === 0) return 'Select attributes...';
      return selectedIds
        .map((valueId) => {
          const v = stockValues.find((sv) => sv.id === valueId);
          return v ? `${v.groupName}: ${v.label}` : '';
        })
        .filter(Boolean)
        .join(', ');
    },
    [stockValues],
  );

  const handleSave = async () => {
    if (!merchantId || !categoryId || !name || price === '' || !Number.isFinite(Number(price))) {
      toast({
        title: 'Error',
        description: 'Merchant, Category, Name, and a valid Price are required.',
        variant: 'destructive',
      });
      return;
    }
    const stockPayload = toStockPayload(inventoryRows);
    const stockJson = JSON.stringify(stockPayload);
    const stockChanged = stockJson !== savedStock.current;
    const stockProblem = stockChanged ? findStockProblem(inventoryRows) : null;
    if (stockProblem) {
      toast({ title: 'Stock not saved', description: stockProblem, variant: 'destructive' });
      return;
    }
    setLoading(true);
    try {
      // Stock goes first: it is not part of the item's approval, and a row the
      // server rejects then stops the save before an item change is submitted.
      if (stockChanged) {
        const stockRes = await bffFetch('/api/inventory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ itemId: id, bulkCombinations: stockPayload }),
        });
        if (!stockRes.ok) {
          const err = await stockRes.json().catch(() => ({}));
          throw new Error(`Stock not saved: ${err.error || 'please try again.'}`);
        }
        savedStock.current = stockJson;
      }

      let newImageUrl = imageUrl;
      if (imageFiles.length > 0) {
        const readFileAsDataUrl = (file: File): Promise<string> =>
          new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.readAsDataURL(file);
          });
        const urls = await Promise.all(imageFiles.map(readFileAsDataUrl));
        newImageUrl = JSON.stringify(urls);
      }

      const optionGroups = attributes
        .filter((a) => a.name.trim())
        .map((a) => ({
          name: a.name,
          values: a.values
            .filter((v) => v.label.trim())
            .map((v) => ({ label: v.label, priceDelta: v.priceDelta || '0' })),
        }));

      const res = await bffFetch('/api/merchants/items', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          merchantId,
          categoryId,
          name,
          description: description || null,
          price,
          imageUrl: newImageUrl || null,
          videoUrl: videoUrl || null,
          status,
          sellingOption,
          requiresMerchantAvailabilityConfirmation,
          optionGroups: optionGroups.length > 0 ? optionGroups : [],
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(stockChanged ? `${err.error} Stock levels were saved.` : err.error);
      }

      toast({
        title: 'Item update submitted for approval',
        description: stockChanged ? 'Stock levels were saved.' : undefined,
      });
      router.push('/admin/merchants');
    } catch (e: any) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  if (fetching) return <div className="p-8">Loading...</div>;

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <Card>
        <CardContent className="pt-6">
          <h2 className="text-2xl font-bold mb-1">Edit Item</h2>
          <p className="text-muted-foreground mb-6">Update item details.</p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <Label>Merchant</Label>
              <Select value={merchantId} onValueChange={setMerchantId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select merchant" />
                </SelectTrigger>
                <SelectContent>
                  {merchants.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Category</Label>
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <Label>Description</Label>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div>
              <Label>Price (ETB)</Label>
              <Input type="number" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
            <div>
              <Label>Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">ACTIVE</SelectItem>
                  <SelectItem value="INACTIVE">INACTIVE</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {isBnplEnabled ? (
              <div>
                <Label>Selling Option</Label>
                <Select value={sellingOption} onValueChange={setSellingOption}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BNPL_ONLY">BNPL Only</SelectItem>
                    <SelectItem value="DIRECT_ONLY">Direct Payment Only</SelectItem>
                    <SelectItem value="BOTH">Both (BNPL + Direct)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div>
                <Label>Selling Option</Label>
                <Input value="Direct Payment Only" disabled />
              </div>
            )}
            <div>
              <Label>Images (first image is the main display image)</Label>
              <Input
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  setImageFiles(files);
                  Promise.all(
                    files.map(
                      (f) =>
                        new Promise<string>((resolve) => {
                          const reader = new FileReader();
                          reader.onload = () => resolve(reader.result as string);
                          reader.readAsDataURL(f);
                        }),
                    ),
                  ).then(setImagePreviews);
                }}
              />
              {imagePreviews.length > 0 && (
                <div className="flex flex-wrap gap-3 mt-3">
                  {imagePreviews.map((src, i) => (
                    <div key={i} className="relative">
                      <img
                        src={src}
                        alt={`Preview ${i + 1}`}
                        className="h-20 w-20 rounded-lg border bg-white object-cover"
                      />
                      {i === 0 && imagePreviews.length > 1 && (
                        <span className="absolute -top-1 -right-1 bg-orange-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-medium">
                          Main
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <Label>Product video URL</Label>
              <Input
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://youtube.com/..."
              />
            </div>
            <div className="flex items-center space-x-2 pt-8">
              <Checkbox
                id="requiresConfirmation"
                checked={requiresMerchantAvailabilityConfirmation}
                onCheckedChange={(checked) =>
                  setRequiresMerchantAvailabilityConfirmation(!!checked)
                }
              />
              <div className="grid gap-1.5 leading-none">
                <Label
                  htmlFor="requiresConfirmation"
                  className="text-sm font-medium leading-none cursor-pointer"
                >
                  Require merchant availability confirmation
                </Label>
                <p className="text-xs text-muted-foreground">
                  If enabled, the merchant must confirm the item is in stock before the order
                  proceeds.
                </p>
              </div>
            </div>
          </div>

          {/* Attributes */}
          <div className="mt-8">
            <div className="flex items-center justify-between mb-2">
              <Label className="text-base font-semibold">
                Attributes (e.g. Color, Size) with price adjustments
              </Label>
              <Button variant="outline" onClick={addAttribute}>
                Add Attribute
              </Button>
            </div>
            {attributes.length === 0 && (
              <p className="text-sm text-muted-foreground">No attributes added.</p>
            )}
            {attributes.map((attr, ai) => (
              <div key={ai} className="border rounded p-4 mb-3">
                <div className="flex gap-4 items-end mb-2">
                  <div className="flex-1">
                    <Label>Attribute name</Label>
                    <Input
                      value={attr.name}
                      onChange={(e) => {
                        const c = [...attributes];
                        c[ai]!.name = e.target.value;
                        setAttributes(c);
                      }}
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setAttributes(attributes.filter((_, i) => i !== ai))}
                  >
                    Remove
                  </Button>
                </div>
                {attr.values.map((v, vi) => (
                  <div key={vi} className="flex gap-2 items-end ml-4 mb-1">
                    <div className="flex-1">
                      <Label>Value</Label>
                      <Input
                        value={v.label}
                        onChange={(e) => {
                          const c = [...attributes];
                          c[ai]!.values[vi]!.label = e.target.value;
                          setAttributes(c);
                        }}
                      />
                    </div>
                    <div className="w-32">
                      <Label>Price +/-</Label>
                      <Input
                        type="number"
                        value={v.priceDelta}
                        onChange={(e) => {
                          const c = [...attributes];
                          c[ai]!.values[vi]!.priceDelta = e.target.value;
                          setAttributes(c);
                        }}
                      />
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const c = [...attributes];
                        c[ai]!.values = c[ai]!.values.filter((_, i) => i !== vi);
                        setAttributes(c);
                      }}
                    >
                      ×
                    </Button>
                  </div>
                ))}
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-4 mt-1"
                  onClick={() => {
                    const c = [...attributes];
                    c[ai]!.values.push({ label: '', priceDelta: '0' });
                    setAttributes(c);
                  }}
                >
                  + Add value
                </Button>
              </div>
            ))}
          </div>

          {/* Inventory by attribute value + location */}
          <div className="mt-6">
            <div className="flex items-center justify-between mb-2">
              <Label className="text-base font-semibold">
                Inventory by attribute value + location (available quantity)
              </Label>
              <Button
                variant="outline"
                onClick={addInventoryRow}
                disabled={!hasStockValues || !hasLocations}
              >
                Add Location
              </Button>
            </div>
            {!hasStockValues && (
              <p className="text-sm text-muted-foreground">
                {hasUnapprovedValues
                  ? 'Stock can be set here once these attribute values are approved.'
                  : 'Add attribute values first to assign inventory.'}
              </p>
            )}
            {hasStockValues && hasUnapprovedValues && (
              <p className="text-sm text-muted-foreground mb-2">
                New or renamed attribute values can be given stock once this change is approved.
              </p>
            )}
            {hasStockValues && !hasLocations && (
              <p className="text-sm text-muted-foreground">
                No stock locations available for this merchant. Create locations first.
              </p>
            )}
            {inventoryRows.map((row, ri) => (
              <div key={ri} className="grid grid-cols-12 gap-2 mb-2 items-end">
                {/* col-span-5: Attribute values multi-select popover */}
                <div className="col-span-5">
                  {ri === 0 && (
                    <Label className="text-xs text-muted-foreground mb-1 block">
                      Attribute values
                    </Label>
                  )}
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className="w-full justify-start font-normal text-left h-auto min-h-10 whitespace-normal"
                      >
                        <span
                          className={
                            row.selectedValueIds.length === 0 ? 'text-muted-foreground' : ''
                          }
                        >
                          {getComboLabel(row.selectedValueIds)}
                        </span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-64 p-3" align="start">
                      <div className="space-y-2 max-h-60 overflow-y-auto">
                        {stockValues.map((ov) => (
                          <label
                            key={ov.id}
                            className="flex items-center gap-2 cursor-pointer text-sm"
                          >
                            <Checkbox
                              checked={row.selectedValueIds.includes(ov.id)}
                              onCheckedChange={() => toggleInventoryValue(ri, ov.id)}
                            />
                            {ov.groupName}: {ov.label}
                          </label>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>

                {/* col-span-4: Location dropdown */}
                <div className="col-span-4">
                  {ri === 0 && (
                    <Label className="text-xs text-muted-foreground mb-1 block">&nbsp;</Label>
                  )}
                  <Select
                    value={row.locationId}
                    onValueChange={(v) => updateInventoryRow(ri, 'locationId', v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Location" />
                    </SelectTrigger>
                    <SelectContent>
                      {locations.map((loc) => (
                        <SelectItem key={loc.id} value={loc.id}>
                          {loc.name}
                          {loc.status !== 'ACTIVE' ? ' (inactive)' : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* col-span-2: Quantity */}
                <div className="col-span-2">
                  {ri === 0 && (
                    <Label className="text-xs text-muted-foreground mb-1 block">&nbsp;</Label>
                  )}
                  <Input
                    type="number"
                    min="0"
                    value={row.quantity}
                    onChange={(e) => updateInventoryRow(ri, 'quantity', e.target.value)}
                  />
                </div>

                {/* col-span-1: Delete */}
                <div className="col-span-1">
                  {ri === 0 && (
                    <Label className="text-xs text-muted-foreground mb-1 block">&nbsp;</Label>
                  )}
                  <Button
                    variant="destructive"
                    size="sm"
                    className="w-full"
                    onClick={() => removeInventoryRow(ri)}
                  >
                    X
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-3 mt-8">
            <Button variant="outline" onClick={() => router.push('/admin/merchants')}>
              Cancel
            </Button>
            <Button
              className="bg-amber-500 hover:bg-amber-600"
              onClick={handleSave}
              disabled={loading}
            >
              {loading ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
