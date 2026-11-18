'use client';

/* Moved from gebeya/src/app/admin/branch/page.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import { Badge } from '@/shared/shadcn/badge';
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/shared/shadcn/dialog';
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
import { Textarea } from '@/shared/shadcn/textarea';
import { Switch } from '@/shared/shadcn/switch';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { PlusCircle, Upload, Pencil, Trash2, Eye, EyeOff, RotateCcw, Send } from 'lucide-react';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import type { Translate } from '@/shared/i18n/translate';
import { checkFileName } from '@/shared/lib/file-names';
import { useCodeLabel } from '@/shared/gebeya/hooks/use-labels';
type TabKey = 'merchants' | 'merchant-users' | 'product-categories';

// --- Validation helpers ---
const PHONE_REGEX = /^(09\d{8}|9\d{8}|\+2519\d{8})$/;
const ACCOUNT_NUMBER_REGEX = /^7\d{12}$/;
const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp'];

/** Validation messages are under marketplace.branchPage.validation. */
function validateAccountNumber(value: string, t: Translate): string | null {
  if (!value.trim()) return t('validation.accountNumberRequired');
  if (!ACCOUNT_NUMBER_REGEX.test(value.trim())) return t('validation.accountNumberFormat');
  return null;
}

function validatePhone(value: string, t: Translate): string | null {
  if (!value.trim()) return t('validation.phoneRequired');
  if (!PHONE_REGEX.test(value.trim())) return t('validation.phoneFormat');
  return null;
}

function validateEmail(value: string, t: Translate): string | null {
  if (!value.trim()) return null; // email is optional for merchants
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) return t('validation.emailFormat');
  return null;
}

function validateRequired(value: string, field: string, t: Translate): string | null {
  if (!value.trim()) return t('validation.required', { field });
  return null;
}

export default function BranchPage() {
  const codeLabel = useCodeLabel();
  const t = useTranslations('marketplace.branchPage');
  useRequirePermission('branch');
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<TabKey>('merchants');
  const [merchants, setMerchants] = useState<any[]>([]);
  const [pendingMerchants, setPendingMerchants] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [merchantUsers, setMerchantUsers] = useState<any[]>([]);
  const [allMerchants, setAllMerchants] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  // Merchant form
  const [merchantDialogOpen, setMerchantDialogOpen] = useState(false);
  const [editingMerchant, setEditingMerchant] = useState<any>(null);
  const [merchantName, setMerchantName] = useState('');
  const [merchantAccountNumber, setMerchantAccountNumber] = useState('');
  const [merchantIconFile, setMerchantIconFile] = useState<File | null>(null);
  const [merchantIconPreview, setMerchantIconPreview] = useState('');
  const [merchantContactPersonName, setMerchantContactPersonName] = useState('');
  const [merchantContactPersonPhone, setMerchantContactPersonPhone] = useState('');
  const [merchantContactPersonEmail, setMerchantContactPersonEmail] = useState('');
  const [merchantAdditionalContact, setMerchantAdditionalContact] = useState('');
  const [merchantBnplEnabled, setMerchantBnplEnabled] = useState(true);
  const [merchantStatus, setMerchantStatus] = useState('ACTIVE');
  const [merchantErrors, setMerchantErrors] = useState<Record<string, string | null>>({});

  // Merchant user form - editing
  const [editingMerchantUser, setEditingMerchantUser] = useState<any>(null);
  const [muEditDialogOpen, setMuEditDialogOpen] = useState(false);
  const [muEditFullName, setMuEditFullName] = useState('');
  const [muEditEmail, setMuEditEmail] = useState('');
  const [muEditPhone, setMuEditPhone] = useState('');
  const [muEditStatus, setMuEditStatus] = useState('Active');
  const [muEditMerchantId, setMuEditMerchantId] = useState('');
  const [muEditErrors, setMuEditErrors] = useState<Record<string, string | null>>({});

  // Merchant user form - validation
  const [muErrors, setMuErrors] = useState<Record<string, string | null>>({});

  // Category form
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<any>(null);
  const [categoryName, setCategoryName] = useState('');

  // Merchant user form
  const [muFullName, setMuFullName] = useState('');
  const [muEmail, setMuEmail] = useState('');
  const [muPhone, setMuPhone] = useState('');
  const [muPassword, setMuPassword] = useState('');
  const [muRole, setMuRole] = useState('Merchant');
  const [muMerchantId, setMuMerchantId] = useState('');
  const [showMuPassword, setShowMuPassword] = useState(false);

  const fetchMerchants = useCallback(async () => {
    try {
      const res = await bffFetch('/api/merchants');
      if (res.ok) setMerchants(await res.json());
    } catch {
      /* ignore */
    }
    // Also fetch pending merchant creations
    try {
      const res = await bffFetch('/api/change-requests/decision');
      if (res.ok) {
        const all = await res.json();
        const pendingCreates = all.filter(
          (pc: any) =>
            pc.entityType === 'Merchant' && pc.changeType === 'CREATE' && pc.status === 'PENDING',
        );
        setPendingMerchants(
          pendingCreates.map((pc: any) => {
            const payload = JSON.parse(pc.payload);
            return {
              id: pc.id,
              name: payload.created?.name || 'N/A',
              accountNumber: payload.created?.accountNumber || null,
              contactPersonName: payload.created?.contactPersonName || null,
              status: 'PENDING_APPROVAL',
              iconUrl: payload.created?.iconUrl || null,
              bnplEnabled: payload.created?.bnplEnabled,
              _isPending: true,
            };
          }),
        );
      }
    } catch {
      /* ignore */
    }
  }, []);

  const fetchCategories = useCallback(async () => {
    try {
      const res = await bffFetch('/api/merchants/categories');
      if (res.ok) setCategories(await res.json());
    } catch {
      /* ignore */
    }
  }, []);

  const fetchMerchantUsers = useCallback(async () => {
    try {
      const res = await bffFetch('/api/access-control/users');
      if (res.ok) {
        const users = await res.json();
        setMerchantUsers(users.filter((u: any) => u.role === 'Merchant'));
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    fetchMerchants();
    fetchCategories();
    fetchMerchantUsers();
  }, [fetchMerchants, fetchCategories, fetchMerchantUsers]);

  useEffect(() => {
    setAllMerchants(merchants.filter((m) => m.status === 'ACTIVE'));
  }, [merchants]);

  // --- Merchants Tab ---
  const resetMerchantForm = () => {
    setEditingMerchant(null);
    setMerchantName('');
    setMerchantAccountNumber('');
    setMerchantIconFile(null);
    setMerchantIconPreview('');
    setMerchantContactPersonName('');
    setMerchantContactPersonPhone('');
    setMerchantContactPersonEmail('');
    setMerchantAdditionalContact('');
    setMerchantBnplEnabled(true);
    setMerchantStatus('ACTIVE');
    setMerchantErrors({});
  };

  const handleSaveMerchant = async () => {
    // Validate all fields
    const errors: Record<string, string | null> = {};
    errors.name = validateRequired(merchantName, t('name'), t);
    errors.accountNumber = validateAccountNumber(merchantAccountNumber, t);
    errors.contactPersonName = validateRequired(
      merchantContactPersonName,
      t('contactPersonName'),
      t,
    );
    errors.contactPersonPhone = validatePhone(merchantContactPersonPhone, t);
    errors.contactPersonEmail = validateEmail(merchantContactPersonEmail, t);
    // Name and account number are unique among merchants on file and those waiting for
    // approval (the server checks again, across every branch).
    const others = [...merchants, ...pendingMerchants].filter(
      (m) => !editingMerchant || m.id !== editingMerchant.id,
    );
    const name = merchantName.trim().toLowerCase();
    const account = merchantAccountNumber.trim();
    if (!errors.name && others.some((m) => String(m.name ?? '').trim().toLowerCase() === name))
      errors.name = t('validation.nameTaken');
    if (
      !errors.accountNumber &&
      others.some((m) => String(m.accountNumber ?? '').trim() === account)
    )
      errors.accountNumber = t('validation.accountNumberTaken');
    setMerchantErrors(errors);

    const hasErrors = Object.values(errors).some((e) => e !== null);
    if (hasErrors) return;

    setLoading(true);
    try {
      let iconUrl: string | null = null;
      if (merchantIconFile) {
        const reader = new FileReader();
        iconUrl = await new Promise<string>((resolve) => {
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(merchantIconFile);
        });
      } else if (editingMerchant?.iconUrl) {
        iconUrl = editingMerchant.iconUrl;
      }

      const method = editingMerchant ? 'PUT' : 'POST';
      const body = editingMerchant
        ? {
            id: editingMerchant.id,
            name: merchantName,
            status: merchantStatus,
            accountNumber: merchantAccountNumber,
            iconUrl,
            contactPersonName: merchantContactPersonName,
            contactPersonPhone: merchantContactPersonPhone,
            contactPersonEmail: merchantContactPersonEmail,
            additionalContactInfo: merchantAdditionalContact,
            bnplEnabled: merchantBnplEnabled,
          }
        : {
            name: merchantName,
            status: merchantStatus,
            accountNumber: merchantAccountNumber,
            iconUrl,
            contactPersonName: merchantContactPersonName,
            contactPersonPhone: merchantContactPersonPhone,
            contactPersonEmail: merchantContactPersonEmail,
            additionalContactInfo: merchantAdditionalContact,
            bnplEnabled: merchantBnplEnabled,
          };
      const res = await bffFetch('/api/merchants', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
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
        title: editingMerchant
          ? t('updateSubmittedForApproval')
          : t('merchantSubmittedForApproval'),
      });
      setMerchantDialogOpen(false);
      resetMerchantForm();
      fetchMerchants();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteMerchant = async (id: string) => {
    try {
      const res = await bffFetch(`/api/merchants?id=${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('deleteFailed'));
      toast({ title: t('deleteSubmittedForApproval') });
      fetchMerchants();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    }
  };

  // --- Categories Tab ---
  const handleSaveCategory = async () => {
    setLoading(true);
    try {
      const method = editingCategory ? 'PUT' : 'POST';
      const body = editingCategory
        ? { id: editingCategory.id, name: categoryName }
        : { name: categoryName };
      const res = await bffFetch('/api/merchants/categories', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error);
      }
      toast({ title: editingCategory ? t('categoryUpdated') : t('categoryCreated') });
      setCategoryDialogOpen(false);
      setEditingCategory(null);
      setCategoryName('');
      fetchCategories();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCategory = async (id: string) => {
    try {
      const res = await bffFetch(`/api/merchants/categories?id=${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('deleteFailed'));
      toast({ title: t('categoryDeleted') });
      fetchCategories();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    }
  };

  // --- Merchant Users Tab ---
  const handleCreateMerchantUser = async () => {
    // Validate all fields
    const errors: Record<string, string | null> = {};
    errors.fullName = validateRequired(muFullName, t('fullName'), t);
    errors.email = muEmail.trim() ? validateEmail(muEmail, t) : t('validation.emailRequired');
    if (!muEmail.trim()) errors.email = t('validation.emailRequired');
    else {
      const emailErr = validateEmail(muEmail, t);
      if (emailErr) errors.email = emailErr;
    }
    errors.phone = validatePhone(muPhone, t);
    errors.merchantId = !muMerchantId ? t('validation.merchantRequired') : null;
    setMuErrors(errors);

    const hasErrors = Object.values(errors).some((e) => e !== null);
    if (hasErrors) return;

    setLoading(true);
    try {
      const res = await bffFetch('/api/access-control/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: muFullName,
          email: muEmail,
          phoneNumber: muPhone,
          password: muPassword || undefined,
          role: muRole,
          providerId: null,
          status: 'Active',
          merchantId: muMerchantId || undefined,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        const msg = err.error || t('createUserFailed');
        // Surface specific field errors inline
        if (msg.toLowerCase().includes('email already exists')) {
          setMuErrors((prev) => ({ ...prev, email: msg }));
        } else if (msg.toLowerCase().includes('phone number already exists')) {
          setMuErrors((prev) => ({ ...prev, phone: msg }));
        }
        throw new Error(msg);
      }
      toast({ title: t('merchantUserSubmittedFor') });
      setMuFullName('');
      setMuEmail('');
      setMuPhone('');
      setMuPassword('');
      setMuMerchantId('');
      setMuErrors({});
      fetchMerchantUsers();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleEditMerchantUser = async () => {
    if (!editingMerchantUser) return;
    const errors: Record<string, string | null> = {};
    errors.fullName = validateRequired(muEditFullName, t('fullName'), t);
    errors.email = !muEditEmail.trim()
      ? t('validation.emailRequired')
      : validateEmail(muEditEmail, t);
    errors.phone = validatePhone(muEditPhone, t);
    setMuEditErrors(errors);
    if (Object.values(errors).some((e) => e !== null)) return;

    setLoading(true);
    try {
      const res = await bffFetch('/api/access-control/users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingMerchantUser.id,
          fullName: muEditFullName,
          email: muEditEmail,
          phoneNumber: muEditPhone,
          status: muEditStatus,
          merchantId: muEditMerchantId || null,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        const msg = err.error || t('updateUserFailed');
        if (msg.toLowerCase().includes('email already exists')) {
          setMuEditErrors((prev) => ({ ...prev, email: msg }));
        } else if (msg.toLowerCase().includes('phone number already exists')) {
          setMuEditErrors((prev) => ({ ...prev, phone: msg }));
        }
        throw new Error(msg);
      }
      toast({ title: t('merchantUserUpdated') });
      setMuEditDialogOpen(false);
      setEditingMerchantUser(null);
      setMuEditErrors({});
      fetchMerchantUsers();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteMerchantUser = async (id: string) => {
    try {
      const body = JSON.stringify({ id });
      const res = await bffFetch('/api/access-control/users', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      if (!res.ok) throw new Error(t('deleteFailed'));
      toast({ title: t('merchantUserDeleted') });
      fetchMerchantUsers();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    }
  };

  const handleResendMerchantSms = async (userId: string, userName: string) => {
    try {
      const res = await bffFetch('/api/access-control/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: userId, action: 'resend-sms' }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || t('failedToResendSms'));
      }
      toast({ title: t('smsSent'), description: t('loginCredentialsResentTo', { userName }) });
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    }
  };

  const handleResetMerchantPassword = async (userId: string, userName: string) => {
    try {
      const res = await bffFetch('/api/access-control/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: userId, action: 'reset-password' }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || t('failedToResetPassword'));
      }
      toast({ title: t('passwordReset'), description: t('newPasswordSentVia', { userName }) });
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    }
  };

  const tabs: { key: TabKey; label: string }[] = [
    { key: 'merchants', label: t('merchants') },
    { key: 'merchant-users', label: t('merchantUsers') },
    { key: 'product-categories', label: t('productCategories') },
  ];

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">{t('branch')}</h2>
        <p className="text-muted-foreground">{t('createAndManageMerchants')}</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.key
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Merchants Tab */}
      {activeTab === 'merchants' && (
        <Card>
          <CardContent className="pt-6">
            <div className="flex justify-end mb-4">
              <Dialog
                open={merchantDialogOpen}
                onOpenChange={(o) => {
                  setMerchantDialogOpen(o);
                  if (!o) resetMerchantForm();
                }}
              >
                <DialogTrigger asChild>
                  <Button className="bg-orange-500 hover:bg-orange-600">
                    <PlusCircle className="mr-2 h-4 w-4" />
                    {t('addMerchant')}
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>
                      {editingMerchant ? t('editMerchant') : t('addMerchant')}
                    </DialogTitle>
                  </DialogHeader>
                  <div className="space-y-6">
                    {/* Basic Information */}
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                        {t('basicInformation')}
                      </h3>
                      <div>
                        <Label>
                          {t('name')} <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          value={merchantName}
                          onChange={(e) => {
                            setMerchantName(e.target.value);
                            setMerchantErrors((prev) => ({ ...prev, name: null }));
                          }}
                          placeholder={t('merchantName')}
                        />
                        {merchantErrors.name && (
                          <p className="text-sm text-destructive mt-1">{merchantErrors.name}</p>
                        )}
                      </div>
                      <div>
                        <Label>
                          {t('accountNumber')} <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          value={merchantAccountNumber}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D/g, '');
                            setMerchantAccountNumber(v);
                            setMerchantErrors((prev) => ({ ...prev, accountNumber: null }));
                          }}
                          placeholder={t('accountNumberStartsWith')}
                          maxLength={13}
                        />
                        {merchantErrors.accountNumber && (
                          <p className="text-sm text-destructive mt-1">
                            {merchantErrors.accountNumber}
                          </p>
                        )}
                      </div>
                      <div>
                        <Label>{t('status')}</Label>
                        <Select value={merchantStatus} onValueChange={setMerchantStatus}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ACTIVE">{t('active')}</SelectItem>
                            <SelectItem value="INACTIVE">{t('inactive')}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label>{t('icon')}</Label>
                        <div className="flex items-center gap-4">
                          {(merchantIconPreview || editingMerchant?.iconUrl) && (
                            <img
                              src={merchantIconPreview || editingMerchant?.iconUrl}
                              alt={t('merchantIconPreview')}
                              className="h-16 w-16 rounded-lg object-cover border"
                            />
                          )}
                          <label className="flex items-center gap-2 px-4 py-2 border rounded-md cursor-pointer hover:bg-muted transition-colors text-sm">
                            <Upload className="h-4 w-4" />
                            {merchantIconFile ? merchantIconFile.name : t('uploadIcon')}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/gif,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0] || null;
                                if (file) {
                                  const ALLOWED_TYPES = [
                                    'image/jpeg',
                                    'image/png',
                                    'image/gif',
                                    'image/webp',
                                  ];
                                  if (!ALLOWED_TYPES.includes(file.type)) {
                                    toast({
                                      title: t('invalidFileType'),
                                      description: t('pleaseUploadAJpeg'),
                                      variant: 'destructive',
                                    });
                                    e.target.value = '';
                                    return;
                                  }
                                  const nameError = checkFileName(file.name, IMAGE_EXTENSIONS);
                                  if (nameError) {
                                    toast({
                                      title: t('invalidFileName'),
                                      description: nameError,
                                      variant: 'destructive',
                                    });
                                    e.target.value = '';
                                    return;
                                  }
                                  if (file.size > 5 * 1024 * 1024) {
                                    toast({
                                      title: t('fileTooLarge'),
                                      description: t('imageMustBeUnder'),
                                      variant: 'destructive',
                                    });
                                    e.target.value = '';
                                    return;
                                  }
                                }
                                setMerchantIconFile(file);
                                if (file) {
                                  const reader = new FileReader();
                                  reader.onload = () =>
                                    setMerchantIconPreview(reader.result as string);
                                  reader.readAsDataURL(file);
                                } else {
                                  setMerchantIconPreview('');
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* BNPL Toggle */}
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                        {t('paymentOptions')}
                      </h3>
                      <div className="flex items-center justify-between rounded-lg border p-4">
                        <div className="space-y-0.5">
                          <Label className="text-base">{t('enableBnplBuyNow')}</Label>
                          <p className="text-sm text-muted-foreground">
                            {t('allowThisMerchantTo')}
                          </p>
                        </div>
                        <Switch
                          checked={merchantBnplEnabled}
                          onCheckedChange={setMerchantBnplEnabled}
                        />
                      </div>
                    </div>

                    {/* Business Deal / Contact Person */}
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                        {t('businessDealInformation')}
                      </h3>
                      <div>
                        <Label>
                          {t('contactPersonName')} <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          value={merchantContactPersonName}
                          onChange={(e) => {
                            setMerchantContactPersonName(e.target.value);
                            setMerchantErrors((prev) => ({ ...prev, contactPersonName: null }));
                          }}
                          placeholder={t('fullNameOfContact')}
                        />
                        {merchantErrors.contactPersonName && (
                          <p className="text-sm text-destructive mt-1">
                            {merchantErrors.contactPersonName}
                          </p>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <Label>
                            {t('contactPersonPhone')} <span className="text-red-500">*</span>
                          </Label>
                          <Input
                            value={merchantContactPersonPhone}
                            onChange={(e) => {
                              setMerchantContactPersonPhone(e.target.value);
                              setMerchantErrors((prev) => ({ ...prev, contactPersonPhone: null }));
                            }}
                            placeholder={t('eG0912345678')}
                          />
                          {merchantErrors.contactPersonPhone && (
                            <p className="text-sm text-destructive mt-1">
                              {merchantErrors.contactPersonPhone}
                            </p>
                          )}
                        </div>
                        <div>
                          <Label>{t('contactPersonEmail')}</Label>
                          <Input
                            type="email"
                            value={merchantContactPersonEmail}
                            onChange={(e) => {
                              setMerchantContactPersonEmail(e.target.value);
                              setMerchantErrors((prev) => ({ ...prev, contactPersonEmail: null }));
                            }}
                            placeholder={t('emailAddress')}
                          />
                          {merchantErrors.contactPersonEmail && (
                            <p className="text-sm text-destructive mt-1">
                              {merchantErrors.contactPersonEmail}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Additional Contact Info */}
                    <div className="space-y-4">
                      <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                        {t('additionalContactInformation')}
                      </h3>
                      <div>
                        <Label>{t('extraContactDetails')}</Label>
                        <Textarea
                          value={merchantAdditionalContact}
                          onChange={(e) => setMerchantAdditionalContact(e.target.value)}
                          placeholder={t('anyAdditionalContactInformation')}
                          rows={3}
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={() => setMerchantDialogOpen(false)}>
                        {t('cancel')}
                      </Button>
                      <Button onClick={handleSaveMerchant} disabled={loading}>
                        {loading ? t('saving') : t('save')}
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('name')}</TableHead>
                  <TableHead>{t('accountNumber')}</TableHead>
                  <TableHead>{t('contactPerson')}</TableHead>
                  <TableHead>{t('status')}</TableHead>
                  <TableHead className="text-right">{t('actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...merchants, ...pendingMerchants].map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        {m.iconUrl && (
                          <img src={m.iconUrl} alt="" className="h-8 w-8 rounded object-cover" />
                        )}
                        {m.name}
                      </div>
                    </TableCell>
                    <TableCell>{m.accountNumber || '-'}</TableCell>
                    <TableCell>{m.contactPersonName || '-'}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          m.status === 'ACTIVE'
                            ? 'default'
                            : m.status === 'PENDING_APPROVAL'
                              ? 'outline'
                              : 'secondary'
                        }
                      >
                        {m.status === 'PENDING_APPROVAL' ? t('pending') : m.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right space-x-2">
                      {!m._isPending && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingMerchant(m);
                              setMerchantName(m.name);
                              setMerchantAccountNumber(m.accountNumber || '');
                              setMerchantIconPreview(m.iconUrl || '');
                              setMerchantContactPersonName(m.contactPersonName || '');
                              setMerchantContactPersonPhone(m.contactPersonPhone || '');
                              setMerchantContactPersonEmail(m.contactPersonEmail || '');
                              setMerchantAdditionalContact(m.additionalContactInfo || '');
                              setMerchantBnplEnabled(m.bnplEnabled !== false);
                              setMerchantStatus(m.status || 'ACTIVE');
                              setMerchantDialogOpen(true);
                            }}
                          >
                            {t('edit')}
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button size="sm" variant="destructive">
                                {t('delete')}
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>
                                  {t('delete2', { name: m.name })}
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                  {t('thisActionWillSubmit')}
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                                <AlertDialogAction onClick={() => handleDeleteMerchant(m.id)}>
                                  {t('delete')}
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </>
                      )}
                      {m._isPending && (
                        <span className="text-sm text-muted-foreground">
                          {t('awaitingApproval')}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {merchants.length === 0 && pendingMerchants.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                      {t('noMerchantsFound')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Merchant Users Tab */}
      {activeTab === 'merchant-users' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('registerMerchantUser')}</CardTitle>
              <CardDescription>{t('createPlatformUsersWith')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label>
                  {t('associateMerchant')} <span className="text-red-500">*</span>
                </Label>
                <Select
                  value={muMerchantId}
                  onValueChange={(v) => {
                    setMuMerchantId(v);
                    setMuErrors((prev) => ({ ...prev, merchantId: null }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t('selectMerchant')} />
                  </SelectTrigger>
                  <SelectContent>
                    {allMerchants.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {muErrors.merchantId && (
                  <p className="text-sm text-destructive mt-1">{muErrors.merchantId}</p>
                )}
              </div>
              <div>
                <Label>
                  {t('fullName')} <span className="text-red-500">*</span>
                </Label>
                <Input
                  value={muFullName}
                  onChange={(e) => {
                    setMuFullName(e.target.value);
                    setMuErrors((prev) => ({ ...prev, fullName: null }));
                  }}
                />
                {muErrors.fullName && (
                  <p className="text-sm text-destructive mt-1">{muErrors.fullName}</p>
                )}
              </div>
              <div>
                <Label>
                  {t('email')} <span className="text-red-500">*</span>
                </Label>
                <Input
                  type="email"
                  value={muEmail}
                  onChange={(e) => {
                    setMuEmail(e.target.value);
                    setMuErrors((prev) => ({ ...prev, email: null }));
                  }}
                />
                {muErrors.email && (
                  <p className="text-sm text-destructive mt-1">{muErrors.email}</p>
                )}
              </div>
              <div>
                <Label>
                  {t('phone')} <span className="text-red-500">*</span>
                </Label>
                <Input
                  value={muPhone}
                  onChange={(e) => {
                    setMuPhone(e.target.value);
                    setMuErrors((prev) => ({ ...prev, phone: null }));
                  }}
                  placeholder={t('eG0912345678')}
                />
                {muErrors.phone && (
                  <p className="text-sm text-destructive mt-1">{muErrors.phone}</p>
                )}
              </div>
              <div>
                <Label>{t('passwordOptionalAutoGenerated')}</Label>
                <div className="relative">
                  <Input
                    type={showMuPassword ? 'text' : 'password'}
                    value={muPassword}
                    onChange={(e) => setMuPassword(e.target.value)}
                    placeholder={t('leaveBlankToAuto')}
                    className="pr-10"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="absolute right-0 top-0 h-full px-3 hover:bg-transparent"
                    onClick={() => setShowMuPassword(!showMuPassword)}
                  >
                    {showMuPassword ? (
                      <EyeOff className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <Eye className="h-4 w-4 text-muted-foreground" />
                    )}
                  </Button>
                </div>
              </div>
              <div>
                <Label>{t('role')}</Label>
                <Select value={muRole} onValueChange={setMuRole}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Merchant">{t('merchant')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <p className="text-sm text-muted-foreground">{t('usersCreatedHereWill')}</p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setMuFullName('');
                    setMuEmail('');
                    setMuPhone('');
                    setMuPassword('');
                    setMuMerchantId('');
                    setMuErrors({});
                  }}
                >
                  {t('cancel')}
                </Button>
                <Button
                  className="bg-amber-500 hover:bg-amber-600"
                  onClick={handleCreateMerchantUser}
                  disabled={loading}
                >
                  {t('submitForApproval')}
                </Button>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t('existingMerchantUsers')}</CardTitle>
              <CardDescription>{t('accountsWithTheMerchant')}</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('name')}</TableHead>
                    <TableHead>{t('email')}</TableHead>
                    <TableHead>{t('phone')}</TableHead>
                    <TableHead>{t('merchant')}</TableHead>
                    <TableHead>{t('role')}</TableHead>
                    <TableHead>{t('actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {merchantUsers.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell>{u.fullName}</TableCell>
                      <TableCell>{u.email}</TableCell>
                      <TableCell>{u.phoneNumber}</TableCell>
                      <TableCell>{u.merchantName || u.providerName || '-'}</TableCell>
                      <TableCell>{u.role}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 px-2"
                            title={t('resendSms')}
                            onClick={() => handleResendMerchantSms(u.id, u.fullName)}
                          >
                            <Send className="h-3.5 w-3.5" />
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-8 px-2"
                                title={t('resetPassword')}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>
                                  {t('resetPasswordFor', { fullName: u.fullName })}
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                  {t('aNewPasswordWill', { phoneNumber: u.phoneNumber })}
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                                <AlertDialogAction
                                  onClick={() => handleResetMerchantPassword(u.id, u.fullName)}
                                >
                                  {t('resetPassword')}
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8"
                            onClick={() => {
                              setEditingMerchantUser(u);
                              setMuEditFullName(u.fullName);
                              setMuEditEmail(u.email);
                              setMuEditPhone(u.phoneNumber);
                              setMuEditStatus(u.status || 'Active');
                              setMuEditMerchantId(u.merchantId || '');
                              setMuEditErrors({});
                              setMuEditDialogOpen(true);
                            }}
                          >
                            <Pencil className="h-3 w-3 mr-1" />
                            {t('edit')}
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button size="sm" variant="destructive" className="h-8">
                                <Trash2 className="h-3 w-3 mr-1" />
                                {t('delete')}
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>
                                  {t('delete3', { fullName: u.fullName })}
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                  {t('thisActionCannotBe')}
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                                <AlertDialogAction onClick={() => handleDeleteMerchantUser(u.id)}>
                                  {t('delete')}
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {merchantUsers.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                        {t('noMerchantUsersFound')}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Edit Merchant User Dialog */}
          <Dialog
            open={muEditDialogOpen}
            onOpenChange={(o) => {
              setMuEditDialogOpen(o);
              if (!o) {
                setEditingMerchantUser(null);
                setMuEditErrors({});
              }
            }}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t('editMerchantUser')}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div>
                  <Label>{t('associateMerchant')}</Label>
                  <Select value={muEditMerchantId} onValueChange={setMuEditMerchantId}>
                    <SelectTrigger>
                      <SelectValue placeholder={t('selectMerchant')} />
                    </SelectTrigger>
                    <SelectContent>
                      {allMerchants.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>
                    {t('fullName2')} <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    value={muEditFullName}
                    onChange={(e) => {
                      setMuEditFullName(e.target.value);
                      setMuEditErrors((prev) => ({ ...prev, fullName: null }));
                    }}
                  />
                  {muEditErrors.fullName && (
                    <p className="text-sm text-destructive mt-1">{muEditErrors.fullName}</p>
                  )}
                </div>
                <div>
                  <Label>
                    {t('email')} <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    type="email"
                    value={muEditEmail}
                    onChange={(e) => {
                      setMuEditEmail(e.target.value);
                      setMuEditErrors((prev) => ({ ...prev, email: null }));
                    }}
                  />
                  {muEditErrors.email && (
                    <p className="text-sm text-destructive mt-1">{muEditErrors.email}</p>
                  )}
                </div>
                <div>
                  <Label>
                    {t('phone')} <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    value={muEditPhone}
                    onChange={(e) => {
                      setMuEditPhone(e.target.value);
                      setMuEditErrors((prev) => ({ ...prev, phone: null }));
                    }}
                    placeholder={t('eG0912345678')}
                  />
                  {muEditErrors.phone && (
                    <p className="text-sm text-destructive mt-1">{muEditErrors.phone}</p>
                  )}
                </div>
                <div>
                  <Label>{t('status')}</Label>
                  <Select value={muEditStatus} onValueChange={setMuEditStatus}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">{t('active')}</SelectItem>
                      <SelectItem value="Inactive">{t('inactive')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setMuEditDialogOpen(false)}>
                    {t('cancel')}
                  </Button>
                  <Button onClick={handleEditMerchantUser} disabled={loading}>
                    {loading ? t('saving') : t('saveChanges')}
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      )}

      {/* Product Categories Tab */}
      {activeTab === 'product-categories' && (
        <Card>
          <CardContent className="pt-6">
            <div className="flex justify-end mb-4">
              <Dialog
                open={categoryDialogOpen}
                onOpenChange={(o) => {
                  setCategoryDialogOpen(o);
                  if (!o) {
                    setEditingCategory(null);
                    setCategoryName('');
                  }
                }}
              >
                <DialogTrigger asChild>
                  <Button className="bg-orange-500 hover:bg-orange-600">
                    <PlusCircle className="mr-2 h-4 w-4" />
                    {t('addCategory')}
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>
                      {editingCategory ? t('editCategory') : t('addCategory')}
                    </DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div>
                      <Label>{t('name')}</Label>
                      <Input
                        value={categoryName}
                        onChange={(e) => setCategoryName(e.target.value)}
                        placeholder={t('categoryName')}
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={() => setCategoryDialogOpen(false)}>
                        {t('cancel')}
                      </Button>
                      <Button
                        onClick={handleSaveCategory}
                        disabled={loading || !categoryName.trim()}
                      >
                        {loading ? t('saving') : t('save')}
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('name')}</TableHead>
                  <TableHead>{t('status')}</TableHead>
                  <TableHead className="text-right">{t('actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {categories.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{codeLabel(c.status)}</Badge>
                    </TableCell>
                    <TableCell className="text-right space-x-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingCategory(c);
                          setCategoryName(c.name);
                          setCategoryDialogOpen(true);
                        }}
                      >
                        {t('edit')}
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="sm" variant="destructive">
                            {t('delete')}
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>{t('delete2', { name: c.name })}</AlertDialogTitle>
                            <AlertDialogDescription>
                              {t('thisWillPermanentlyDelete')}
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                            <AlertDialogAction onClick={() => handleDeleteCategory(c.id)}>
                              {t('delete')}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </TableCell>
                  </TableRow>
                ))}
                {categories.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3} className="text-center text-muted-foreground py-8">
                      {t('noCategoriesFound')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
