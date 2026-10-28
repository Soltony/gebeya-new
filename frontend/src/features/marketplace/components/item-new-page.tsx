'use client';

/* Moved from gebeya/src/app/admin/merchants/items/new/page.tsx; imports adapted to AppCore. */
import { useState, useEffect } from 'react';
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
import { useAuth } from '@/shared/gebeya/hooks/use-auth';

import { bffFetch } from '@/infrastructure/api/bff-fetch';

export default function NewItemPage() {
  useRequirePermission('merchants');
  const router = useRouter();
  const { toast } = useToast();
  const { currentUser } = useAuth();
  const isMerchantUser = !!currentUser?.merchantId;
  const [merchants, setMerchants] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const [merchantId, setMerchantId] = useState(currentUser?.merchantId || '');
  const [categoryId, setCategoryId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [sellingOption, setSellingOption] = useState('BNPL_ONLY');
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [requiresMerchantAvailabilityConfirmation, setRequiresMerchantAvailabilityConfirmation] =
    useState(true);
  const [trackInventory, setTrackInventory] = useState(false);

  // Determine if the selected merchant has BNPL enabled
  const selectedMerchant = merchants.find((m: any) => String(m.id) === String(merchantId));
  const isBnplEnabled = selectedMerchant?.bnplEnabled === true;

  // When merchant changes, reset selling option appropriately
  useEffect(() => {
    if (merchantId) {
      const m = merchants.find((x: any) => String(x.id) === String(merchantId));
      setSellingOption(m?.bnplEnabled ? 'BNPL_ONLY' : 'DIRECT_ONLY');
    }
  }, [merchantId, merchants]);
  // Attributes (option groups)
  const [attributes, setAttributes] = useState<
    { name: string; values: { label: string; priceDelta: string }[] }[]
  >([]);

  // Auto-set merchantId when the logged-in user is a merchant
  useEffect(() => {
    if (currentUser?.merchantId) {
      setMerchantId(currentUser.merchantId);
    }
  }, [currentUser?.merchantId]);

  useEffect(() => {
    Promise.all([
      bffFetch('/api/merchants').then((r) => r.json()),
      bffFetch('/api/merchants/categories').then((r) => r.json()),
    ]).then(([m, c]) => {
      setMerchants(Array.isArray(m) ? m : []);
      setCategories(c.filter?.((x: any) => x.status === 'ACTIVE') || []);
    });
  }, []);

  const addAttribute = () => {
    setAttributes([...attributes, { name: '', values: [{ label: '', priceDelta: '0' }] }]);
  };

  const handleSave = async () => {
    if (!merchantId || !categoryId || !name || !price) {
      toast({
        title: 'Error',
        description: 'Merchant, Category, Name, and Price are required.',
        variant: 'destructive',
      });
      return;
    }
    setLoading(true);
    try {
      let imageUrl: string | null = null;
      if (imageFiles.length > 0) {
        const readFileAsDataUrl = (file: File): Promise<string> =>
          new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.readAsDataURL(file);
          });
        const urls = await Promise.all(imageFiles.map(readFileAsDataUrl));
        imageUrl = JSON.stringify(urls);
      }

      // Build option groups from attributes
      const optionGroups = attributes
        .filter((a) => a.name.trim())
        .map((a) => ({
          name: a.name,
          values: a.values
            .filter((v) => v.label.trim())
            .map((v) => ({
              label: v.label,
              priceDelta: v.priceDelta || '0',
            })),
        }));

      const res = await bffFetch('/api/merchants/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchantId,
          categoryId,
          name,
          description: description || null,
          price,
          imageUrl,
          videoUrl: videoUrl || null,
          status,
          sellingOption,
          requiresMerchantAvailabilityConfirmation,
          trackInventory,
          optionGroups: optionGroups.length > 0 ? optionGroups : undefined,
        }),
      });

      if (!res.ok) {
        let msg = 'An unexpected error occurred. Please try again.';
        try {
          const ct = res.headers.get('content-type') || '';
          if (ct.includes('application/json')) {
            const err = await res.json();
            msg = err.error || msg;
          }
        } catch {
          /* ignore parse errors */
        }
        throw new Error(msg);
      }

      toast({
        title: 'Item submitted for approval',
        description: 'Stock can be set from Edit Item once it is approved.',
      });
      router.push('/admin/merchants');
    } catch (e: any) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <Card>
        <CardContent className="pt-6">
          <h2 className="text-2xl font-bold mb-1">Add Item</h2>
          <p className="text-muted-foreground mb-6">Item details used by borrowers in the shop.</p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {!isMerchantUser && (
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
            )}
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
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Item name"
              />
            </div>
            <div>
              <Label>Description</Label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Description"
              />
            </div>
            <div>
              <Label>Price (ETB)</Label>
              <Input
                type="number"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
              />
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
                accept="image/jpeg,image/png,image/gif,image/webp"
                multiple
                onChange={(e) => {
                  const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
                  const MAX_SIZE = 5 * 1024 * 1024; // 5 MB
                  const rawFiles = Array.from(e.target.files || []);
                  const validFiles: File[] = [];
                  for (const f of rawFiles) {
                    if (!ALLOWED_TYPES.includes(f.type)) {
                      toast({
                        title: 'Invalid file type',
                        description: `"${f.name}" is not an allowed image type. Use JPEG, PNG, GIF, or WebP.`,
                        variant: 'destructive',
                      });
                      continue;
                    }
                    if (f.size > MAX_SIZE) {
                      toast({
                        title: 'File too large',
                        description: `"${f.name}" exceeds the 5 MB limit.`,
                        variant: 'destructive',
                      });
                      continue;
                    }
                    validFiles.push(f);
                  }
                  if (validFiles.length > 10) {
                    toast({
                      title: 'Too many images',
                      description: 'A maximum of 10 images is allowed.',
                      variant: 'destructive',
                    });
                    validFiles.length = 10;
                  }
                  setImageFiles(validFiles);
                  // Generate previews
                  Promise.all(
                    validFiles.map(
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
              <Label>Product video URL (YouTube, TikTok, etc.)</Label>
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
                  Orders reserve stock and are refused when it runs out. The item has no stock until
                  it is entered from Edit Item, after approval.
                </p>
              </div>
            </div>
          </div>

          {/* Attributes section */}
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
                        const copy = [...attributes];
                        copy[ai]!.name = e.target.value;
                        setAttributes(copy);
                      }}
                      placeholder="e.g. Color"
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
                          const copy = [...attributes];
                          copy[ai]!.values[vi]!.label = e.target.value;
                          setAttributes(copy);
                        }}
                        placeholder="e.g. Red"
                      />
                    </div>
                    <div className="w-32">
                      <Label>Price +/-</Label>
                      <Input
                        type="number"
                        value={v.priceDelta}
                        onChange={(e) => {
                          const copy = [...attributes];
                          copy[ai]!.values[vi]!.priceDelta = e.target.value;
                          setAttributes(copy);
                        }}
                      />
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const copy = [...attributes];
                        copy[ai]!.values = copy[ai]!.values.filter((_, i) => i !== vi);
                        setAttributes(copy);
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
                    const copy = [...attributes];
                    copy[ai]!.values.push({ label: '', priceDelta: '0' });
                    setAttributes(copy);
                  }}
                >
                  + Add value
                </Button>
              </div>
            ))}
          </div>

          {/* Inventory by attribute value + location */}
          <div className="mt-6">
            <Label className="text-base font-semibold">
              Inventory by attribute value + location (available quantity)
            </Label>
            <p className="text-sm text-muted-foreground mt-2">
              Stock can be set from Edit Item once this item is approved.
            </p>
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
