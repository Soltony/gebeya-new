'use client';

/* Moved from gebeya/src/app/admin/merchants/items/[id]/page.tsx; imports adapted to AppCore. */
import { useState, useEffect, useMemo, useRef, use } from 'react';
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
import { Checkbox } from '@/shared/shadcn/checkbox';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { ItemStockCard, type ItemStockCardHandle } from './item-stock-card';
import type { StockAttribute } from '../types';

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
  const [trackInventory, setTrackInventory] = useState(false);

  // Determine if the selected merchant has BNPL enabled
  const selectedMerchant = merchants.find((m: any) => String(m.id) === String(merchantId));
  const isBnplEnabled = selectedMerchant?.bnplEnabled === true;

  const [attributes, setAttributes] = useState<
    { name: string; values: { id?: string; label: string; priceDelta: string }[] }[]
  >([]);

  // Stock is held against the item as saved: attributes edited on this page
  // only get ids once the change is approved, so until then they hold none.
  const [saved, setSaved] = useState<{
    merchantId: string;
    attributes: StockAttribute[];
    trackInventory: boolean;
    lowStockThreshold: number | null;
  } | null>(null);
  const stockCard = useRef<ItemStockCardHandle>(null);

  useEffect(() => {
    Promise.all([
      bffFetch('/api/merchants').then((r) => r.json()),
      bffFetch('/api/merchants/categories').then((r) => r.json()),
      bffFetch(`/api/shop/${id}`).then((r) => r.json()),
    ]).then(([m, c, item]) => {
      setMerchants(Array.isArray(m) ? m : []);
      setCategories(c.filter?.((x: any) => x.status === 'ACTIVE') || []);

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
        setTrackInventory(!!item.trackInventory);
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

        setSaved({
          merchantId: item.merchantId,
          attributes: (item.optionGroups || []).map((g: any) => ({
            id: g.id,
            name: g.name,
            values: (g.values || []).map((v: any) => ({ id: v.id, label: v.label })),
          })),
          trackInventory: !!item.trackInventory,
          lowStockThreshold: item.lowStockThreshold ?? null,
        });
      }
      setFetching(false);
    });
  }, [id]);

  const addAttribute = () => {
    setAttributes([...attributes, { name: '', values: [{ label: '', priceDelta: '0' }] }]);
  };

  // Attribute values typed on this page that are not saved yet.
  const hasUnapprovedValues = useMemo(() => {
    const known = new Set(
      (saved?.attributes ?? []).flatMap((a) =>
        a.values.map((v) => `${a.name.trim()}#${v.label.trim()}`),
      ),
    );
    return attributes.some(
      (a) =>
        a.name.trim() &&
        a.values.some((v) => v.label.trim() && !known.has(`${a.name.trim()}#${v.label.trim()}`)),
    );
  }, [attributes, saved]);

  const handleSave = async () => {
    if (!merchantId || !categoryId || !name || price === '' || !Number.isFinite(Number(price))) {
      toast({
        title: 'Error',
        description: 'Merchant, Category, Name, and a valid Price are required.',
        variant: 'destructive',
      });
      return;
    }
    setLoading(true);
    let stockSaved = false;
    try {
      // Stock goes first: it is not part of the item's approval, and a count the
      // server refuses then stops the save before an item change is submitted.
      try {
        stockSaved = (await stockCard.current?.saveIfChanged()) ?? false;
      } catch (e: any) {
        throw new Error(`Stock not saved: ${e.message}`, { cause: e });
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
          trackInventory,
          optionGroups: optionGroups.length > 0 ? optionGroups : [],
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(stockSaved ? `${err.error} Stock levels were saved.` : err.error);
      }

      toast({
        title: 'Item update submitted for approval',
        description: stockSaved ? 'Stock levels were saved.' : undefined,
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
            <div className="flex items-center space-x-2 pt-2">
              <Checkbox
                id="trackInventory"
                checked={trackInventory}
                onCheckedChange={(checked) => setTrackInventory(!!checked)}
              />
              <div className="grid gap-1.5 leading-none">
                <Label
                  htmlFor="trackInventory"
                  className="text-sm font-medium leading-none cursor-pointer"
                >
                  Track stock
                </Label>
                <p className="text-xs text-muted-foreground">
                  Orders reserve the stock below and are refused when it runs out. Changing this
                  needs approval; enter the stock first.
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

          {saved && (
            <ItemStockCard
              ref={stockCard}
              itemId={id}
              merchantId={saved.merchantId}
              attributes={saved.attributes}
              trackInventory={saved.trackInventory}
              lowStockThreshold={saved.lowStockThreshold}
              hasUnapprovedValues={hasUnapprovedValues}
            />
          )}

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
