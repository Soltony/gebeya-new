'use client';

/* Moved from gebeya/src/app/admin/districts/page.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useState, useEffect, useCallback, useRef } from 'react';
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
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import {
  PlusCircle,
  Upload,
  Building2,
  MapPin,
  Users,
  ChevronRight,
  FileSpreadsheet,
  Eye,
  EyeOff,
  RotateCcw,
  Send,
} from 'lucide-react';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { checkFileName } from '@/shared/lib/file-names';
import { useCodeLabel } from '@/shared/gebeya/hooks/use-labels';
type TabKey = 'districts-branches' | 'branch-user-access';

interface District {
  id: string;
  name: string;
  status: string;
  _count: { branches: number };
  createdAt: string;
}

interface Branch {
  id: string;
  name: string;
  districtId: string;
  status: string;
  district: { id: string; name: string };
  _count: { users: number };
}

interface BranchUser {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  role: string;
  status: string;
  branchId: string | null;
  branchName: string | null;
  districtName: string | null;
}

export default function DistrictsPage() {
  const codeLabel = useCodeLabel();
  const t = useTranslations('organization.districtsPage');
  useRequirePermission('branch');
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<TabKey>('districts-branches');

  // Districts state
  const [districts, setDistricts] = useState<District[]>([]);
  const [selectedDistrict, setSelectedDistrict] = useState<District | null>(null);
  const [districtDialogOpen, setDistrictDialogOpen] = useState(false);
  const [editingDistrict, setEditingDistrict] = useState<District | null>(null);
  const [districtName, setDistrictName] = useState('');
  const [districtStatus, setDistrictStatus] = useState('ACTIVE');

  // Branches state
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchDialogOpen, setBranchDialogOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [branchName, setBranchName] = useState('');
  const [branchStatus, setBranchStatus] = useState('ACTIVE');

  // Bulk upload state
  const [bulkDialogOpen, setBulkDialogOpen] = useState(false);
  const [bulkFile, setBulkFile] = useState<File | null>(null);
  const bulkFileInputRef = useRef<HTMLInputElement>(null);

  // Branch users state
  const [branchUsers, setBranchUsers] = useState<BranchUser[]>([]);
  const [allBranches, setAllBranches] = useState<Branch[]>([]);
  const [roles, setRoles] = useState<{ id: string; name: string }[]>([]);
  const [buFullName, setBuFullName] = useState('');
  const [buEmail, setBuEmail] = useState('');
  const [buPhone, setBuPhone] = useState('');
  const [buPassword, setBuPassword] = useState('');
  const [buRole, setBuRole] = useState('');
  const [buBranchId, setBuBranchId] = useState('');
  const [buDistrictId, setBuDistrictId] = useState('');
  const [editingBranchUser, setEditingBranchUser] = useState<BranchUser | null>(null);
  const [branchUserDialogOpen, setBranchUserDialogOpen] = useState(false);
  const [buEditBranchId, setBuEditBranchId] = useState('');
  const [buEditDistrictId, setBuEditDistrictId] = useState('');
  const [buEditFullName, setBuEditFullName] = useState('');
  const [buEditEmail, setBuEditEmail] = useState('');
  const [buEditPhone, setBuEditPhone] = useState('');
  const [buEditStatus, setBuEditStatus] = useState('Active');

  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  // Pagination state
  const DISTRICTS_PAGE_SIZE = 10;
  const BRANCHES_PAGE_SIZE = 10;
  const [districtsPage, setDistrictsPage] = useState(1);
  const [branchesPage, setBranchesPage] = useState(1);

  // Pagination helpers
  const totalDistrictPages = Math.max(1, Math.ceil(districts.length / DISTRICTS_PAGE_SIZE));
  const paginatedDistricts = districts.slice(
    (districtsPage - 1) * DISTRICTS_PAGE_SIZE,
    districtsPage * DISTRICTS_PAGE_SIZE,
  );
  const totalBranchPages = Math.max(1, Math.ceil(branches.length / BRANCHES_PAGE_SIZE));
  const paginatedBranches = branches.slice(
    (branchesPage - 1) * BRANCHES_PAGE_SIZE,
    branchesPage * BRANCHES_PAGE_SIZE,
  );

  // ── fetch helpers ────────────────────────────────────────────────────────────

  const fetchDistricts = useCallback(async () => {
    try {
      const res = await bffFetch('/api/districts');
      if (res.ok) setDistricts(await res.json());
    } catch {
      /* ignore */
    }
  }, []);

  const fetchBranches = useCallback(async (districtId?: string) => {
    try {
      const url = districtId
        ? `/api/districts/branches?districtId=${districtId}`
        : '/api/districts/branches';
      const res = await bffFetch(url);
      if (res.ok) setBranches(await res.json());
    } catch {
      /* ignore */
    }
  }, []);

  const fetchAllBranches = useCallback(async () => {
    try {
      const res = await bffFetch('/api/districts/branches');
      if (res.ok) setAllBranches(await res.json());
    } catch {
      /* ignore */
    }
  }, []);

  const fetchBranchUsers = useCallback(async () => {
    try {
      const res = await bffFetch('/api/districts/branch-users');
      if (res.ok) setBranchUsers(await res.json());
    } catch {
      /* ignore */
    }
  }, []);

  const fetchRoles = useCallback(async () => {
    try {
      const res = await bffFetch('/api/access-control/roles');
      if (res.ok) {
        const data = await res.json();
        setRoles(
          data
            .filter((r: any) => r.name === 'Branch')
            .map((r: any) => ({ id: r.id, name: r.name })),
        );
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    fetchDistricts();
  }, [fetchDistricts]);

  useEffect(() => {
    if (activeTab === 'branch-user-access') {
      fetchBranchUsers();
      fetchAllBranches();
      fetchRoles();
    }
  }, [activeTab, fetchBranchUsers, fetchAllBranches, fetchRoles]);

  useEffect(() => {
    if (selectedDistrict) {
      fetchBranches(selectedDistrict.id);
      setBranchesPage(1);
    } else {
      setBranches([]);
    }
  }, [selectedDistrict, fetchBranches]);

  // ── District CRUD ────────────────────────────────────────────────────────────

  const resetDistrictForm = () => {
    setEditingDistrict(null);
    setDistrictName('');
    setDistrictStatus('ACTIVE');
  };

  const handleSaveDistrict = async () => {
    setLoading(true);
    try {
      const method = editingDistrict ? 'PUT' : 'POST';
      const body = editingDistrict
        ? { id: editingDistrict.id, name: districtName, status: districtStatus }
        : { name: districtName, status: districtStatus };

      const res = await bffFetch('/api/districts', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || t('failedToSaveDistrict'));
      }

      toast({ title: editingDistrict ? t('districtUpdated') : t('districtCreated') });
      setDistrictDialogOpen(false);
      resetDistrictForm();
      await fetchDistricts();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteDistrict = async (id: string) => {
    try {
      const res = await bffFetch(`/api/districts?id=${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('deleteFailed'));
      toast({ title: t('districtDeleted') });
      if (selectedDistrict?.id === id) setSelectedDistrict(null);
      await fetchDistricts();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    }
  };

  // ── Branch CRUD ──────────────────────────────────────────────────────────────

  const resetBranchForm = () => {
    setEditingBranch(null);
    setBranchName('');
    setBranchStatus('ACTIVE');
  };

  const handleSaveBranch = async () => {
    if (!selectedDistrict) return;
    setLoading(true);
    try {
      const method = editingBranch ? 'PUT' : 'POST';
      const body = editingBranch
        ? {
            id: editingBranch.id,
            name: branchName,
            districtId: selectedDistrict.id,
            status: branchStatus,
          }
        : { name: branchName, districtId: selectedDistrict.id, status: branchStatus };

      const res = await bffFetch('/api/districts/branches', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || t('failedToSaveBranch'));
      }

      toast({ title: editingBranch ? t('branchUpdated') : t('branchCreated') });
      setBranchDialogOpen(false);
      resetBranchForm();
      await fetchBranches(selectedDistrict.id);
      await fetchDistricts(); // refresh branch counts
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteBranch = async (id: string) => {
    try {
      const res = await bffFetch(`/api/districts/branches?id=${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('deleteFailed'));
      toast({ title: t('branchDeleted') });
      if (selectedDistrict) {
        await fetchBranches(selectedDistrict.id);
        await fetchDistricts();
      }
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    }
  };

  // ── Bulk Upload ──────────────────────────────────────────────────────────────

  const handleBulkUpload = async () => {
    if (!bulkFile || !selectedDistrict) return;
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('file', bulkFile);
      formData.append('districtId', selectedDistrict.id);

      const res = await bffFetch('/api/districts/branches/bulk', {
        method: 'POST',
        body: formData,
      });
      const result = await res.json();

      if (!res.ok) throw new Error(result.error || t('uploadFailed'));

      toast({
        title: result.skipped?.length
          ? t('uploadedWithSkipped', {
              created: result.created,
              total: result.total,
              skipped: result.skipped.length,
              names: result.skipped.join(', '),
            })
          : t('uploadedOfBranchesCreated', { created: result.created, total: result.total }),
      });
      setBulkDialogOpen(false);
      setBulkFile(null);
      await fetchBranches(selectedDistrict.id);
      await fetchDistricts();
    } catch (e: any) {
      toast({ title: t('uploadError'), description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  // ── Branch Users CRUD ────────────────────────────────────────────────────────

  const resetBranchUserForm = () => {
    setBuFullName('');
    setBuEmail('');
    setBuPhone('');
    setBuPassword('');
    setBuRole('');
    setBuBranchId('');
    setBuDistrictId('');
  };

  // Filtered branches based on selected district (create form)
  const filteredBranchesForCreate = buDistrictId
    ? allBranches.filter((b) => b.districtId === buDistrictId)
    : [];

  // Filtered branches based on selected district (edit dialog)
  const filteredBranchesForEdit = buEditDistrictId
    ? allBranches.filter((b) => b.districtId === buEditDistrictId)
    : [];

  const handleCreateBranchUser = async () => {
    setLoading(true);
    try {
      const res = await bffFetch('/api/districts/branch-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: buFullName,
          email: buEmail,
          phoneNumber: buPhone,
          password: buPassword || undefined,
          role: buRole,
          branchId: buBranchId,
          status: 'Active',
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || t('failedToCreateBranch'));
      }
      toast({ title: t('branchUserCreatedSuccessfully') });
      resetBranchUserForm();
      await fetchBranchUsers();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateBranchUser = async () => {
    if (!editingBranchUser) return;
    setLoading(true);
    try {
      const res = await bffFetch('/api/districts/branch-users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingBranchUser.id,
          branchId: buEditBranchId,
          fullName: buEditFullName,
          email: buEditEmail,
          phoneNumber: buEditPhone,
          status: buEditStatus,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || t('failedToUpdateBranch'));
      }
      toast({ title: t('branchUserUpdated') });
      setBranchUserDialogOpen(false);
      setEditingBranchUser(null);
      await fetchBranchUsers();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteBranchUser = async (id: string) => {
    try {
      const res = await bffFetch(`/api/districts/branch-users?id=${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('deleteFailed'));
      toast({ title: t('branchUserRemoved') });
      await fetchBranchUsers();
    } catch (e: any) {
      toast({ title: t('error'), description: e.message, variant: 'destructive' });
    }
  };

  const handleResendSms = async (userId: string, userName: string) => {
    try {
      const res = await bffFetch('/api/districts/branch-users', {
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

  const handleResetPassword = async (userId: string, userName: string) => {
    try {
      const res = await bffFetch('/api/districts/branch-users', {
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

  // ── Tabs config ──────────────────────────────────────────────────────────────

  const tabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    {
      key: 'districts-branches',
      label: t('districtsBranches'),
      icon: <Building2 className="h-4 w-4" />,
    },
    {
      key: 'branch-user-access',
      label: t('branchUserAccess'),
      icon: <Users className="h-4 w-4" />,
    },
  ];

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">{t('districtsBranches')}</h2>
        <p className="text-muted-foreground">{t('manageDistrictsBranchesAnd')}</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.key
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── Tab 1: Districts & Branches ── */}
      {activeTab === 'districts-branches' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Districts Panel */}
          <div className="lg:col-span-2">
            <Card className="h-full">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <MapPin className="h-5 w-5" />
                      {t('districts')}
                    </CardTitle>
                    <CardDescription>{t('selectADistrictTo')}</CardDescription>
                  </div>
                  <Dialog
                    open={districtDialogOpen}
                    onOpenChange={(o) => {
                      setDistrictDialogOpen(o);
                      if (!o) resetDistrictForm();
                    }}
                  >
                    <DialogTrigger asChild>
                      <Button size="sm" className="bg-orange-500 hover:bg-orange-600">
                        <PlusCircle className="h-4 w-4 mr-1" />
                        {t('add')}
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>
                          {editingDistrict ? t('editDistrict') : t('addDistrict')}
                        </DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4">
                        <div>
                          <Label>
                            {t('name')} <span className="text-red-500">*</span>
                          </Label>
                          <Input
                            value={districtName}
                            onChange={(e) => setDistrictName(e.target.value)}
                            placeholder={t('districtName')}
                          />
                        </div>
                        <div>
                          <Label>{t('status')}</Label>
                          <Select value={districtStatus} onValueChange={setDistrictStatus}>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="ACTIVE">{t('active')}</SelectItem>
                              <SelectItem value="INACTIVE">{t('inactive')}</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="flex justify-end gap-2">
                          <Button variant="outline" onClick={() => setDistrictDialogOpen(false)}>
                            {t('cancel')}
                          </Button>
                          <Button
                            onClick={handleSaveDistrict}
                            disabled={loading || !districtName.trim()}
                          >
                            {loading ? t('saving') : t('save')}
                          </Button>
                        </div>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {districts.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8 text-sm">
                    {t('noDistrictsFoundAdd')}
                  </p>
                ) : (
                  <div className="divide-y">
                    {paginatedDistricts.map((district) => (
                      <div
                        key={district.id}
                        onClick={() =>
                          setSelectedDistrict(
                            selectedDistrict?.id === district.id ? null : district,
                          )
                        }
                        className={`flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-muted/50 transition-colors ${
                          selectedDistrict?.id === district.id ? 'bg-muted' : ''
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <ChevronRight
                            className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
                              selectedDistrict?.id === district.id ? 'rotate-90' : ''
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="font-medium text-sm truncate">{district.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {t('branch', { count: district._count.branches })}
                            </p>
                          </div>
                        </div>
                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Badge
                            variant={district.status === 'ACTIVE' ? 'default' : 'secondary'}
                            className="text-xs"
                          >
                            {codeLabel(district.status)}
                          </Badge>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            onClick={() => {
                              setEditingDistrict(district);
                              setDistrictName(district.name);
                              setDistrictStatus(district.status);
                              setDistrictDialogOpen(true);
                            }}
                          >
                            {t('edit')}
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                              >
                                {t('delete')}
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>
                                  {t('delete2', { name: district.name })}
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                  {t('thisWillPermanentlyDelete')}
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                                <AlertDialogAction
                                  onClick={() => handleDeleteDistrict(district.id)}
                                >
                                  {t('delete')}
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {districts.length > DISTRICTS_PAGE_SIZE && (
                  <div className="flex items-center justify-between px-4 py-3 border-t">
                    <span className="text-xs text-muted-foreground">
                      {t('pageOfDistricts', {
                        districtsPage,
                        totalDistrictPages,
                        length: districts.length,
                      })}
                    </span>
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        disabled={districtsPage <= 1}
                        onClick={() => setDistrictsPage((p) => p - 1)}
                      >
                        {t('prev')}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        disabled={districtsPage >= totalDistrictPages}
                        onClick={() => setDistrictsPage((p) => p + 1)}
                      >
                        {t('next')}
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Branches Panel */}
          <div className="lg:col-span-3">
            <Card className="h-full">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Building2 className="h-5 w-5" />
                      {selectedDistrict
                        ? t('branches', { name: selectedDistrict.name })
                        : t('branches2')}
                    </CardTitle>
                    <CardDescription>
                      {selectedDistrict
                        ? t('managingBranchesFor', { name: selectedDistrict.name })
                        : t('selectADistrictOn')}
                    </CardDescription>
                  </div>
                  {selectedDistrict && (
                    <div className="flex gap-2">
                      {/* Bulk Upload */}
                      <Dialog
                        open={bulkDialogOpen}
                        onOpenChange={(o) => {
                          setBulkDialogOpen(o);
                          if (!o) setBulkFile(null);
                        }}
                      >
                        <DialogTrigger asChild>
                          <Button size="sm" variant="outline">
                            <FileSpreadsheet className="h-4 w-4 mr-1" />
                            {t('bulkUpload')}
                          </Button>
                        </DialogTrigger>
                        <DialogContent>
                          <DialogHeader>
                            <DialogTitle>{t('bulkUploadBranches')}</DialogTitle>
                          </DialogHeader>
                          <div className="space-y-4">
                            <div className="rounded-md border p-4 bg-muted/40 text-sm space-y-1">
                              <p className="font-medium">{t('excelFileFormat')}</p>
                              <ul className="list-disc list-inside text-muted-foreground space-y-0.5">
                                <li>{t('row1HeaderRow')}</li>
                                <li>{t('columnABranchName')}</li>
                                <li>{t('columnBStatusActive')}</li>
                              </ul>
                            </div>
                            <div>
                              <Label>{t('selectExcelFileXlsx')}</Label>
                              <label className="mt-1 flex items-center gap-2 px-4 py-3 border border-dashed rounded-md cursor-pointer hover:bg-muted transition-colors text-sm text-muted-foreground">
                                <Upload className="h-4 w-4" />
                                {bulkFile ? bulkFile.name : t('clickToChooseFile')}
                                <input
                                  ref={bulkFileInputRef}
                                  type="file"
                                  accept=".xlsx"
                                  className="hidden"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0] || null;
                                    // The server reads .xlsx workbooks only.
                                    const nameError = file
                                      ? checkFileName(file.name, ['xlsx'])
                                      : null;
                                    if (nameError) {
                                      toast({
                                        title: t('invalidFile'),
                                        description: nameError,
                                        variant: 'destructive',
                                      });
                                      e.target.value = '';
                                      setBulkFile(null);
                                      return;
                                    }
                                    setBulkFile(file);
                                  }}
                                />
                              </label>
                            </div>
                            <div className="flex justify-end gap-2">
                              <Button variant="outline" onClick={() => setBulkDialogOpen(false)}>
                                {t('cancel')}
                              </Button>
                              <Button onClick={handleBulkUpload} disabled={loading || !bulkFile}>
                                {loading ? t('uploading') : t('upload')}
                              </Button>
                            </div>
                          </div>
                        </DialogContent>
                      </Dialog>

                      {/* Add Branch */}
                      <Dialog
                        open={branchDialogOpen}
                        onOpenChange={(o) => {
                          setBranchDialogOpen(o);
                          if (!o) resetBranchForm();
                        }}
                      >
                        <DialogTrigger asChild>
                          <Button size="sm" className="bg-orange-500 hover:bg-orange-600">
                            <PlusCircle className="h-4 w-4 mr-1" />
                            {t('addBranch')}
                          </Button>
                        </DialogTrigger>
                        <DialogContent>
                          <DialogHeader>
                            <DialogTitle>
                              {editingBranch
                                ? t('editBranch')
                                : t('addBranchTo', { name: selectedDistrict?.name })}
                            </DialogTitle>
                          </DialogHeader>
                          <div className="space-y-4">
                            <div>
                              <Label>
                                {t('name')} <span className="text-red-500">*</span>
                              </Label>
                              <Input
                                value={branchName}
                                onChange={(e) => setBranchName(e.target.value)}
                                placeholder={t('branchName')}
                              />
                            </div>
                            <div>
                              <Label>{t('status')}</Label>
                              <Select value={branchStatus} onValueChange={setBranchStatus}>
                                <SelectTrigger>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="ACTIVE">{t('active')}</SelectItem>
                                  <SelectItem value="INACTIVE">{t('inactive')}</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="flex justify-end gap-2">
                              <Button variant="outline" onClick={() => setBranchDialogOpen(false)}>
                                {t('cancel')}
                              </Button>
                              <Button
                                onClick={handleSaveBranch}
                                disabled={loading || !branchName.trim()}
                              >
                                {loading ? t('saving') : t('save')}
                              </Button>
                            </div>
                          </div>
                        </DialogContent>
                      </Dialog>
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                {!selectedDistrict ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
                    <MapPin className="h-12 w-12 mb-4 opacity-30" />
                    <p className="text-sm">{t('selectADistrictFrom')}</p>
                  </div>
                ) : branches.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
                    <Building2 className="h-12 w-12 mb-4 opacity-30" />
                    <p className="text-sm">{t('noBranchesInThis')}</p>
                    <p className="text-xs mt-1">{t('useTheAddBranch')}</p>
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('branchName2')}</TableHead>
                        <TableHead>{t('users')}</TableHead>
                        <TableHead>{t('status')}</TableHead>
                        <TableHead className="text-right">{t('actions')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paginatedBranches.map((branch) => (
                        <TableRow key={branch.id}>
                          <TableCell className="font-medium">{branch.name}</TableCell>
                          <TableCell>
                            <span className="flex items-center gap-1 text-muted-foreground text-sm">
                              <Users className="h-3.5 w-3.5" />
                              {branch._count.users}
                            </span>
                          </TableCell>
                          <TableCell>
                            <Badge variant={branch.status === 'ACTIVE' ? 'default' : 'secondary'}>
                              {codeLabel(branch.status)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right space-x-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingBranch(branch);
                                setBranchName(branch.name);
                                setBranchStatus(branch.status);
                                setBranchDialogOpen(true);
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
                                    {t('delete2', { name: branch.name })}
                                  </AlertDialogTitle>
                                  <AlertDialogDescription>
                                    {t('thisWillPermanentlyDelete2')}
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                                  <AlertDialogAction onClick={() => handleDeleteBranch(branch.id)}>
                                    {t('delete')}
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
                {branches.length > BRANCHES_PAGE_SIZE && (
                  <div className="flex items-center justify-between px-4 py-3 border-t">
                    <span className="text-xs text-muted-foreground">
                      {t('pageOfBranches', {
                        branchesPage,
                        totalBranchPages,
                        length: branches.length,
                      })}
                    </span>
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        disabled={branchesPage <= 1}
                        onClick={() => setBranchesPage((p) => p - 1)}
                      >
                        {t('prev')}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        disabled={branchesPage >= totalBranchPages}
                        onClick={() => setBranchesPage((p) => p + 1)}
                      >
                        {t('next')}
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* ── Tab 2: Branch User Access ── */}
      {activeTab === 'branch-user-access' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Create Branch User form */}
          <Card>
            <CardHeader>
              <CardTitle>{t('registerBranchUser')}</CardTitle>
              <CardDescription>{t('createAPlatformUser')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label>
                  {t('fullName')} <span className="text-red-500">*</span>
                </Label>
                <Input
                  value={buFullName}
                  onChange={(e) => setBuFullName(e.target.value)}
                  placeholder={t('fullName2')}
                />
              </div>
              <div>
                <Label>
                  {t('email')} <span className="text-red-500">*</span>
                </Label>
                <Input
                  type="email"
                  value={buEmail}
                  onChange={(e) => setBuEmail(e.target.value)}
                  placeholder={t('emailAddress')}
                />
              </div>
              <div>
                <Label>
                  {t('phoneNumber')} <span className="text-red-500">*</span>
                </Label>
                <Input
                  value={buPhone}
                  onChange={(e) => setBuPhone(e.target.value)}
                  placeholder={t('phoneNumber2')}
                />
              </div>
              <div>
                <Label>{t('passwordOptionalAutoGenerated')}</Label>
                <div className="relative">
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    value={buPassword}
                    onChange={(e) => setBuPassword(e.target.value)}
                    placeholder={t('leaveBlankToAuto')}
                    className="pr-10"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="absolute right-0 top-0 h-full px-3 hover:bg-transparent"
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <Eye className="h-4 w-4 text-muted-foreground" />
                    )}
                  </Button>
                </div>
              </div>
              <div>
                <Label>
                  {t('role')} <span className="text-red-500">*</span>
                </Label>
                <Select value={buRole} onValueChange={setBuRole}>
                  <SelectTrigger>
                    <SelectValue placeholder={t('selectRole')} />
                  </SelectTrigger>
                  <SelectContent>
                    {roles.map((r) => (
                      <SelectItem key={r.id} value={r.name}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>
                  {t('district')} <span className="text-red-500">*</span>
                </Label>
                <Select
                  value={buDistrictId}
                  onValueChange={(val) => {
                    setBuDistrictId(val);
                    setBuBranchId('');
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t('selectDistrict')} />
                  </SelectTrigger>
                  <SelectContent>
                    {districts.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>
                  {t('assignToBranch')} <span className="text-red-500">*</span>
                </Label>
                <Select value={buBranchId} onValueChange={setBuBranchId} disabled={!buDistrictId}>
                  <SelectTrigger>
                    <SelectValue
                      placeholder={buDistrictId ? t('selectBranch') : t('selectADistrictFirst')}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {filteredBranchesForCreate.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-sm text-muted-foreground">{t('aTemporaryPasswordWill')}</p>
              <div className="flex gap-2">
                <Button variant="outline" onClick={resetBranchUserForm} disabled={loading}>
                  {t('clear')}
                </Button>
                <Button
                  className="bg-amber-500 hover:bg-amber-600"
                  onClick={handleCreateBranchUser}
                  disabled={
                    loading || !buFullName || !buEmail || !buPhone || !buRole || !buBranchId
                  }
                >
                  {loading ? t('creating') : t('createBranchUser')}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Branch Users list */}
          <Card>
            <CardHeader>
              <CardTitle>{t('existingBranchUsers')}</CardTitle>
              <CardDescription>{t('usersCurrentlyAssignedTo')}</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('name')}</TableHead>
                    <TableHead>{t('branch2')}</TableHead>
                    <TableHead>{t('district')}</TableHead>
                    <TableHead>{t('role')}</TableHead>
                    <TableHead>{t('status')}</TableHead>
                    <TableHead className="text-right">{t('actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {branchUsers.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell>
                        <div>
                          <p className="font-medium text-sm">{u.fullName}</p>
                          <p className="text-xs text-muted-foreground">{u.email}</p>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{u.branchName ?? '-'}</TableCell>
                      <TableCell className="text-sm">{u.districtName ?? '-'}</TableCell>
                      <TableCell className="text-sm">{u.role}</TableCell>
                      <TableCell>
                        <Badge
                          variant={u.status === 'Active' ? 'default' : 'secondary'}
                          className="text-xs"
                        >
                          {codeLabel(u.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 px-2"
                            title={t('resendSms')}
                            onClick={() => handleResendSms(u.id, u.fullName)}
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
                                  onClick={() => handleResetPassword(u.id, u.fullName)}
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
                              setEditingBranchUser(u);
                              setBuEditBranchId(u.branchId || '');
                              setBuEditFullName(u.fullName);
                              setBuEditEmail(u.email);
                              setBuEditPhone(u.phoneNumber);
                              setBuEditStatus(u.status);
                              const currentBranch = allBranches.find((b) => b.id === u.branchId);
                              setBuEditDistrictId(currentBranch?.districtId || '');
                              setBranchUserDialogOpen(true);
                            }}
                          >
                            {t('edit')}
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button size="sm" variant="destructive" className="h-8">
                                {t('remove')}
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>
                                  {t('remove2', { fullName: u.fullName })}
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                  {t('thisWillPermanentlyDelete3')}
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                                <AlertDialogAction onClick={() => handleDeleteBranchUser(u.id)}>
                                  {t('remove')}
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {branchUsers.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                        {t('noBranchUsersFound')}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Edit Branch User Dialog */}
      <Dialog
        open={branchUserDialogOpen}
        onOpenChange={(o) => {
          setBranchUserDialogOpen(o);
          if (!o) setEditingBranchUser(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('editBranchUser', { fullName: editingBranchUser?.fullName ?? '' })}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>
                {t('fullName')} <span className="text-red-500">*</span>
              </Label>
              <Input
                value={buEditFullName}
                onChange={(e) => setBuEditFullName(e.target.value)}
                placeholder={t('fullName2')}
              />
            </div>
            <div>
              <Label>
                {t('email')} <span className="text-red-500">*</span>
              </Label>
              <Input
                type="email"
                value={buEditEmail}
                onChange={(e) => setBuEditEmail(e.target.value)}
                placeholder={t('emailAddress')}
              />
            </div>
            <div>
              <Label>
                {t('phoneNumber')} <span className="text-red-500">*</span>
              </Label>
              <Input
                value={buEditPhone}
                onChange={(e) => setBuEditPhone(e.target.value)}
                placeholder={t('phoneNumber2')}
              />
            </div>
            <div>
              <Label>{t('status')}</Label>
              <Select value={buEditStatus} onValueChange={setBuEditStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Active">{t('active')}</SelectItem>
                  <SelectItem value="Inactive">{t('inactive')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{t('district')}</Label>
              <Select
                value={buEditDistrictId}
                onValueChange={(val) => {
                  setBuEditDistrictId(val);
                  setBuEditBranchId('');
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t('selectDistrict')} />
                </SelectTrigger>
                <SelectContent>
                  {districts.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{t('assignToBranch')}</Label>
              <Select
                value={buEditBranchId}
                onValueChange={setBuEditBranchId}
                disabled={!buEditDistrictId}
              >
                <SelectTrigger>
                  <SelectValue
                    placeholder={buEditDistrictId ? t('selectBranch') : t('selectADistrictFirst')}
                  />
                </SelectTrigger>
                <SelectContent>
                  {filteredBranchesForEdit.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setBranchUserDialogOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                onClick={handleUpdateBranchUser}
                disabled={
                  loading || !buEditBranchId || !buEditFullName || !buEditEmail || !buEditPhone
                }
              >
                {loading ? t('saving') : t('save')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
