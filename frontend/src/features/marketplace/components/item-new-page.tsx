'use client';

/* Moved from gebeya/src/app/admin/merchants/items/new/page.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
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
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';
import { useAuth } from '@/shared/gebeya/hooks/use-auth';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { checkFileName } from '@/shared/lib/file-names';
import { AttributesEditor, SettingCheckbox, type AttributeDraft } from './attributes-editor';

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp'];

export default function NewItemPage() {
  const t = useTranslations('marketplace.itemNewPage');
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
  // Optional: shown to customers using Amharic (the English when empty).
  const [nameAm, setNameAm] = useState('');
  const [descriptionAm, setDescriptionAm] = useState('');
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
  const [attributes, setAttributes] = useState<AttributeDraft[]>([]);

  // Auto-set merchantId when the logged-in user is a merchant
  useEffect(() => {
    if (currentUser?.merchantId) {
      setMerchantId(currentUser.merchantId);
    }
  }, [currentUser?.merchantId]);

  useEffect(() => {
    Promise.all([
      bffFetch('/api/merchants/options').then((r) => r.json()),
      bffFetch('/api/merchants/categories').then((r) => r.json()),
    ]).then(([m, c]) => {
      setMerchants(Array.isArray(m) ? m : []);
      setCategories(c.filter?.((x: any) => x.status === 'ACTIVE') || []);
    });
  }, []);

  const handleSave = async () => {
    if (!merchantId || !categoryId || !name || !price) {
      toast({
        title: t('error'),
        description: t('merchantCategoryNameAnd'),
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
          nameAm: nameAm.trim() || null,
          descriptionAm: descriptionAm.trim() || null,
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
        let msg = t('unexpectedError');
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
        title: t('itemSubmittedForApproval'),
        description: t('stockCanBeSet'),
      });
      router.push('/admin/merchants');
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">{t('addItem')}</h2>
        <p className="text-muted-foreground">{t('theItemIsSent')}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('details')}</CardTitle>
          <CardDescription>{t('whatBorrowersSeeIn')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {!isMerchantUser && (
              <div>
                <Label>{t('merchant')}</Label>
                <Select value={merchantId} onValueChange={setMerchantId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t('selectMerchant')} />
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
              <Label>{t('category')}</Label>
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger>
                  <SelectValue placeholder={t('selectCategory')} />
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
            {/* English on the left, Amharic (optional) beside it. */}
            <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <Label htmlFor="item-name">{t('name')}</Label>
                <Input
                  id="item-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('itemName')}
                />
              </div>
              <div>
                <Label htmlFor="item-name-am">{t('nameAmharic')}</Label>
                <Input
                  id="item-name-am"
                  lang="am"
                  value={nameAm}
                  onChange={(e) => setNameAm(e.target.value)}
                  placeholder={t('optional')}
                />
              </div>
              <div>
                <Label htmlFor="item-description">{t('description')}</Label>
                <Input
                  id="item-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t('description')}
                />
              </div>
              <div>
                <Label htmlFor="item-description-am">{t('descriptionAmharic')}</Label>
                <Input
                  id="item-description-am"
                  lang="am"
                  value={descriptionAm}
                  onChange={(e) => setDescriptionAm(e.target.value)}
                  placeholder={t('optional')}
                />
              </div>
              <p className="md:col-span-2 -mt-3 text-xs text-muted-foreground">
                {t('amharicHint')}
              </p>
            </div>
            <div>
              <Label>{t('priceEtb')}</Label>
              <Input
                type="number"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
              />
            </div>
            <div>
              <Label>{t('status')}</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">{t('active')}</SelectItem>
                  <SelectItem value="INACTIVE">{t('inactive')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {isBnplEnabled ? (
              <div>
                <Label>{t('sellingOption')}</Label>
                <Select value={sellingOption} onValueChange={setSellingOption}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BNPL_ONLY">{t('bnplOnly')}</SelectItem>
                    <SelectItem value="DIRECT_ONLY">{t('directPaymentOnly')}</SelectItem>
                    <SelectItem value="BOTH">{t('bothBnplDirect')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div>
                <Label>{t('sellingOption')}</Label>
                <Input value={t('directPaymentOnly')} disabled />
              </div>
            )}
            <div>
              <Label>{t('imagesFirstImageIs')}</Label>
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
                        title: t('invalidFileType'),
                        description: t('isNotAnAllowed', { name: f.name }),
                        variant: 'destructive',
                      });
                      continue;
                    }
                    const nameError = checkFileName(f.name, IMAGE_EXTENSIONS);
                    if (nameError) {
                      toast({
                        title: t('invalidFileName'),
                        description: nameError,
                        variant: 'destructive',
                      });
                      continue;
                    }
                    if (f.size > MAX_SIZE) {
                      toast({
                        title: t('fileTooLarge'),
                        description: t('exceedsThe5Mb', { name: f.name }),
                        variant: 'destructive',
                      });
                      continue;
                    }
                    validFiles.push(f);
                  }
                  if (validFiles.length > 10) {
                    toast({
                      title: t('tooManyImages'),
                      description: t('aMaximumOf10'),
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
                        alt={t('preview', { value: i + 1 })}
                        className="h-20 w-20 rounded-lg border bg-white object-cover"
                      />
                      {i === 0 && imagePreviews.length > 1 && (
                        <span className="absolute -top-1 -right-1 bg-orange-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-medium">
                          {t('main')}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <Label>{t('productVideoUrlYoutube')}</Label>
              <Input
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://youtube.com/..."
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('ordering')}</CardTitle>
          <CardDescription>{t('howOrdersForThis')}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <SettingCheckbox
            id="requiresConfirmation"
            checked={requiresMerchantAvailabilityConfirmation}
            onCheckedChange={setRequiresMerchantAvailabilityConfirmation}
            title={t('requireMerchantAvailabilityConfirmation')}
            description={t('theMerchantConfirmsThe')}
          />
          <SettingCheckbox
            id="trackInventory"
            checked={trackInventory}
            onCheckedChange={setTrackInventory}
            title={t('trackStock')}
            description={t('ordersReserveStockAnd')}
          />
        </CardContent>
      </Card>

      <AttributesEditor attributes={attributes} onChange={setAttributes} />

      <div className="flex justify-end gap-3">
        <Button variant="outline" onClick={() => router.push('/admin/merchants')}>
          {t('cancel')}
        </Button>
        <Button className="bg-amber-500 hover:bg-amber-600" onClick={handleSave} disabled={loading}>
          {loading ? t('submitting') : t('submitForApproval')}
        </Button>
      </div>
    </div>
  );
}
