'use client';

/* Moved from gebeya/src/components/admin/sms-management-client.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import React, { useState, useEffect, useCallback } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import { Input } from '@/shared/shadcn/input';
import { Label } from '@/shared/shadcn/label';
import { Textarea } from '@/shared/shadcn/textarea';
import { Badge } from '@/shared/shadcn/badge';
import { Switch } from '@/shared/shadcn/switch';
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogClose,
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
} from '@/shared/shadcn/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/shadcn/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/shadcn/popover';
import { Calendar } from '@/shared/shadcn/calendar';
import { Checkbox } from '@/shared/shadcn/checkbox';
import { ScrollArea } from '@/shared/shadcn/scroll-area';
import { Separator } from '@/shared/shadcn/separator';
import {
  MessageSquare,
  FileText,
  Send,
  History,
  Plus,
  Edit,
  Trash2,
  RefreshCw,
  Search,
  Loader2,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Eye,
  Copy,
  Clock,
  CheckCircle,
  XCircle,
  AlertCircle,
  Users,
  Mail,
  BarChart3,
} from 'lucide-react';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { format, differenceInDays } from 'date-fns';
import type {
  SmsTemplate,
  SmsLog,
  SmsCampaign,
  SmsCampaignTargetCriteria,
  SmsStatus,
  SmsCampaignStatus,
} from '@/shared/gebeya/lib/types';
import { SMS_PLACEHOLDERS } from '@/shared/gebeya/lib/types';
import { cn } from '@/shared/gebeya/lib/utils';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { formatDate } from '@/shared/lib/format';
import { useCodeLabel } from '@/shared/gebeya/hooks/use-labels';
interface Provider {
  id: string;
  name: string;
  products: { id: string; name: string }[];
}

interface SmsStats {
  total: number;
  sent: number;
  delivered: number;
  failed: number;
  pending: number;
}

interface SmsManagementClientProps {
  providers: Provider[];
}

export function SmsManagementClient({ providers }: SmsManagementClientProps) {
  const codeLabel = useCodeLabel();
  const locale = useLocale();
  const tr = useTranslations('sms.smsManagementClient');
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState('overview');

  // Stats
  const [stats, setStats] = useState<SmsStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);

  // Templates
  const [templates, setTemplates] = useState<SmsTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [showTemplateDialog, setShowTemplateDialog] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<SmsTemplate | null>(null);
  const [templateForm, setTemplateForm] = useState({ name: '', content: '', description: '' });
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [deleteTemplateId, setDeleteTemplateId] = useState<string | null>(null);

  // Campaigns
  const [campaigns, setCampaigns] = useState<SmsCampaign[]>([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState(true);
  const [showCampaignDialog, setShowCampaignDialog] = useState(false);
  const [campaignForm, setCampaignForm] = useState<{
    name: string;
    templateId: string;
    customMessage: string;
    scheduleType: 'IMMEDIATE' | 'SCHEDULED';
    scheduledAt: Date | undefined;
    targetCriteria: SmsCampaignTargetCriteria;
  }>({
    name: '',
    templateId: '',
    customMessage: '',
    scheduleType: 'IMMEDIATE',
    scheduledAt: undefined,
    targetCriteria: {},
  });
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<{ count: number; preview: any[] } | null>(null);

  // SMS Logs/History
  const [smsLogs, setSmsLogs] = useState<SmsLog[]>([]);
  const [logsPagination, setLogsPagination] = useState({
    page: 1,
    pageSize: 50,
    total: 0,
    totalPages: 0,
  });
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [logsFilter, setLogsFilter] = useState<{ status: string; search: string }>({
    status: 'all',
    search: '',
  });
  const [selectedLogs, setSelectedLogs] = useState<string[]>([]);
  const [resending, setResending] = useState(false);

  // Quick Send
  const [showQuickSendDialog, setShowQuickSendDialog] = useState(false);
  const [quickSendForm, setQuickSendForm] = useState({ phone: '', message: '', templateId: '' });
  const [sendingQuickSms, setSendingQuickSms] = useState(false);

  // Load data
  const loadStats = useCallback(async () => {
    try {
      setLoadingStats(true);
      const res = await bffFetch('/api/sms/stats');
      if (!res.ok) throw new Error(tr('failedToLoadStats'));
      const data = await res.json();
      setStats(data);
    } catch (error) {
      console.error('Failed to load SMS stats:', error);
    } finally {
      setLoadingStats(false);
    }
  }, [tr]);

  const loadTemplates = useCallback(async () => {
    try {
      setLoadingTemplates(true);
      const res = await bffFetch('/api/sms/templates');
      if (!res.ok) throw new Error(tr('failedToLoadTemplates'));
      const data = await res.json();
      setTemplates(data);
    } catch (error) {
      console.error('Failed to load templates:', error);
      toast({
        title: tr('error'),
        description: tr('failedToLoadTemplates'),
        variant: 'destructive',
      });
    } finally {
      setLoadingTemplates(false);
    }
  }, [toast, tr]);

  const loadCampaigns = useCallback(async () => {
    try {
      setLoadingCampaigns(true);
      const res = await bffFetch('/api/sms/campaigns');
      if (!res.ok) throw new Error(tr('failedToLoadCampaigns'));
      const data = await res.json();
      setCampaigns(
        data.map((c: any) => ({
          ...c,
          targetCriteria:
            typeof c.targetCriteria === 'string' ? JSON.parse(c.targetCriteria) : c.targetCriteria,
        })),
      );
    } catch (error) {
      console.error('Failed to load campaigns:', error);
      toast({
        title: tr('error'),
        description: tr('failedToLoadCampaigns'),
        variant: 'destructive',
      });
    } finally {
      setLoadingCampaigns(false);
    }
  }, [toast, tr]);

  const loadLogs = useCallback(
    async (page = 1) => {
      try {
        setLoadingLogs(true);
        const params = new URLSearchParams({
          page: String(page),
          pageSize: '50',
        });
        if (logsFilter.status && logsFilter.status !== 'all')
          params.set('status', logsFilter.status);
        if (logsFilter.search) params.set('search', logsFilter.search);

        const res = await bffFetch(`/api/sms/logs?${params}`);
        if (!res.ok) throw new Error(tr('failedToLoadLogs'));
        const data = await res.json();
        setSmsLogs(data.logs);
        setLogsPagination(data.pagination);
      } catch (error) {
        console.error('Failed to load SMS logs:', error);
        toast({
          title: tr('error'),
          description: tr('failedToLoadSms'),
          variant: 'destructive',
        });
      } finally {
        setLoadingLogs(false);
      }
    },
    [logsFilter, toast, tr],
  );

  useEffect(() => {
    loadStats();
    loadTemplates();
    loadCampaigns();
    loadLogs();
  }, [loadStats, loadTemplates, loadCampaigns, loadLogs]);

  // Template handlers
  const handleSaveTemplate = async () => {
    if (!templateForm.name.trim() || !templateForm.content.trim()) {
      toast({
        title: tr('error'),
        description: tr('nameAndContentAre'),
        variant: 'destructive',
      });
      return;
    }

    setSavingTemplate(true);
    try {
      const url = editingTemplate
        ? `/api/sms/templates/${editingTemplate.id}`
        : '/api/sms/templates';
      const method = editingTemplate ? 'PATCH' : 'POST';

      const res = await bffFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(templateForm),
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || tr('failedToSaveTemplate'));
      }

      toast({
        title: tr('success'),
        description: tr('templateSuccessfully', {
          action: editingTemplate ? 'updated' : 'created',
        }),
      });
      setShowTemplateDialog(false);
      setEditingTemplate(null);
      setTemplateForm({ name: '', content: '', description: '' });
      loadTemplates();
    } catch (error: any) {
      toast({ title: tr('error'), description: error.message, variant: 'destructive' });
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDeleteTemplate = async () => {
    if (!deleteTemplateId) return;

    try {
      const res = await bffFetch(`/api/sms/templates/${deleteTemplateId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(tr('failedToDeleteTemplate'));

      toast({ title: tr('success'), description: tr('templateDeletedSuccessfully') });
      setDeleteTemplateId(null);
      loadTemplates();
    } catch (error: any) {
      toast({ title: tr('error'), description: error.message, variant: 'destructive' });
    }
  };

  // Campaign handlers
  const handlePreviewRecipients = async () => {
    setPreviewLoading(true);
    try {
      const res = await bffFetch('/api/sms/campaigns/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(campaignForm.targetCriteria),
      });
      if (!res.ok) throw new Error(tr('failedToPreviewRecipients'));
      const data = await res.json();
      setPreviewData(data);
    } catch (error: any) {
      toast({ title: tr('error'), description: error.message, variant: 'destructive' });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleCreateCampaign = async () => {
    if (!campaignForm.name.trim()) {
      toast({
        title: tr('error'),
        description: tr('campaignNameIsRequired'),
        variant: 'destructive',
      });
      return;
    }
    if (!campaignForm.templateId || campaignForm.templateId === 'none') {
      if (!campaignForm.customMessage.trim()) {
        toast({
          title: tr('error'),
          description: tr('selectATemplateOr'),
          variant: 'destructive',
        });
        return;
      }
    }

    setSavingCampaign(true);
    try {
      const res = await bffFetch('/api/sms/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(campaignForm),
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || tr('failedToCreateCampaign'));
      }

      toast({
        title: tr('success'),
        description:
          campaignForm.scheduleType === 'IMMEDIATE'
            ? tr('campaignStartedSmsMessages')
            : tr('campaignScheduledSuccessfully'),
      });
      setShowCampaignDialog(false);
      setCampaignForm({
        name: '',
        templateId: '',
        customMessage: '',
        scheduleType: 'IMMEDIATE',
        scheduledAt: undefined,
        targetCriteria: {},
      });
      setPreviewData(null);
      loadCampaigns();
      loadStats();
    } catch (error: any) {
      toast({ title: tr('error'), description: error.message, variant: 'destructive' });
    } finally {
      setSavingCampaign(false);
    }
  };

  // Resend handlers
  const handleResendSingle = async (logId: string) => {
    try {
      const res = await bffFetch(`/api/sms/logs/${logId}/resend`, { method: 'POST' });
      if (!res.ok) throw new Error(tr('failedToResendSms'));

      toast({ title: tr('success'), description: tr('smsResentSuccessfully') });
      loadLogs(logsPagination.page);
      loadStats();
    } catch (error: any) {
      toast({ title: tr('error'), description: error.message, variant: 'destructive' });
    }
  };

  const handleResendBulk = async () => {
    if (selectedLogs.length === 0) return;

    setResending(true);
    try {
      const res = await bffFetch('/api/sms/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resend-bulk', smsLogIds: selectedLogs }),
      });
      if (!res.ok) throw new Error(tr('failedToResendSms2'));

      const result = await res.json();
      toast({
        title: tr('bulkResendComplete'),
        description: tr('succeededFailedOutOf', {
          successful: result.successful,
          failed: result.failed,
          total: result.total,
        }),
      });
      setSelectedLogs([]);
      loadLogs(logsPagination.page);
      loadStats();
    } catch (error: any) {
      toast({ title: tr('error'), description: error.message, variant: 'destructive' });
    } finally {
      setResending(false);
    }
  };

  // Quick Send handler
  const handleQuickSend = async () => {
    if (!quickSendForm.phone.trim() || !quickSendForm.message.trim()) {
      toast({
        title: tr('error'),
        description: tr('phoneNumberAndMessage'),
        variant: 'destructive',
      });
      return;
    }

    setSendingQuickSms(true);
    try {
      const res = await bffFetch('/api/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientPhone: quickSendForm.phone,
          messageContent: quickSendForm.message,
          templateId: quickSendForm.templateId === 'none' ? undefined : quickSendForm.templateId,
        }),
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || tr('failedToSendSms'));
      }

      const result = await res.json();
      if (result.success) {
        toast({ title: tr('success'), description: tr('smsSentSuccessfully') });
        setShowQuickSendDialog(false);
        setQuickSendForm({ phone: '', message: '', templateId: '' });
        loadLogs(1);
        loadStats();
      } else {
        throw new Error(result.error || tr('smsSendingFailed'));
      }
    } catch (error: any) {
      toast({ title: tr('error'), description: error.message, variant: 'destructive' });
    } finally {
      setSendingQuickSms(false);
    }
  };

  // Status badge renderer
  const renderStatusBadge = (status: SmsStatus | SmsCampaignStatus) => {
    const variants: Record<
      string,
      { variant: 'default' | 'secondary' | 'destructive' | 'outline'; icon: React.ReactNode }
    > = {
      PENDING: { variant: 'secondary', icon: <Clock className="h-3 w-3" /> },
      SENT: { variant: 'default', icon: <CheckCircle className="h-3 w-3" /> },
      DELIVERED: { variant: 'default', icon: <CheckCircle className="h-3 w-3" /> },
      FAILED: { variant: 'destructive', icon: <XCircle className="h-3 w-3" /> },
      DRAFT: { variant: 'outline', icon: <FileText className="h-3 w-3" /> },
      SCHEDULED: { variant: 'secondary', icon: <Clock className="h-3 w-3" /> },
      PROCESSING: { variant: 'default', icon: <Loader2 className="h-3 w-3 animate-spin" /> },
      COMPLETED: { variant: 'default', icon: <CheckCircle className="h-3 w-3" /> },
      CANCELLED: { variant: 'secondary', icon: <XCircle className="h-3 w-3" /> },
    };

    const config = variants[status] || { variant: 'outline', icon: null };

    return (
      <Badge variant={config.variant} className="gap-1">
        {config.icon}
        {codeLabel(status)}
      </Badge>
    );
  };

  const insertPlaceholder = (placeholder: string) => {
    const newContent = templateForm.content + placeholder;
    setTemplateForm({ ...templateForm, content: newContent });
  };

  return (
    <div className="container mx-auto py-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{tr('smsManagement')}</h1>
          <p className="text-muted-foreground">{tr('sendCustomizeAndTrack')}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setShowQuickSendDialog(true)}>
            <Send className="h-4 w-4 mr-2" />
            {tr('quickSend')}
          </Button>
          <Button onClick={() => setShowCampaignDialog(true)}>
            <Plus className="h-4 w-4 mr-2" />
            {tr('newCampaign')}
          </Button>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="overview" className="gap-2">
            <BarChart3 className="h-4 w-4" />
            {tr('overview')}
          </TabsTrigger>
          <TabsTrigger value="templates" className="gap-2">
            <FileText className="h-4 w-4" />
            {tr('templates')}
          </TabsTrigger>
          <TabsTrigger value="campaigns" className="gap-2">
            <Users className="h-4 w-4" />
            {tr('campaigns')}
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-2">
            <History className="h-4 w-4" />
            {tr('history')}
          </TabsTrigger>
        </TabsList>

        {/* Overview Tab */}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{tr('totalSms')}</CardTitle>
                <Mail className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">
                  {loadingStats ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : (
                    stats?.total.toLocaleString() || 0
                  )}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{tr('sent')}</CardTitle>
                <CheckCircle className="h-4 w-4 text-green-500" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-green-600">
                  {loadingStats ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : (
                    stats?.sent.toLocaleString() || 0
                  )}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{tr('delivered')}</CardTitle>
                <CheckCircle className="h-4 w-4 text-blue-500" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-blue-600">
                  {loadingStats ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : (
                    stats?.delivered.toLocaleString() || 0
                  )}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{tr('failed')}</CardTitle>
                <XCircle className="h-4 w-4 text-red-500" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-red-600">
                  {loadingStats ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : (
                    stats?.failed.toLocaleString() || 0
                  )}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">{tr('pending')}</CardTitle>
                <Clock className="h-4 w-4 text-yellow-500" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-yellow-600">
                  {loadingStats ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : (
                    stats?.pending.toLocaleString() || 0
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{tr('recentCampaigns')}</CardTitle>
                <CardDescription>{tr('latestSmsCampaigns')}</CardDescription>
              </CardHeader>
              <CardContent>
                {loadingCampaigns ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="h-6 w-6 animate-spin" />
                  </div>
                ) : campaigns.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8">{tr('noCampaignsYet')}</p>
                ) : (
                  <div className="space-y-4">
                    {campaigns.slice(0, 5).map((campaign) => (
                      <div key={campaign.id} className="flex items-center justify-between">
                        <div>
                          <p className="font-medium">{campaign.name}</p>
                          <p className="text-sm text-muted-foreground">
                            {tr('recipients', { totalRecipients: campaign.totalRecipients })}
                          </p>
                        </div>
                        {renderStatusBadge(campaign.status)}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{tr('availableTemplates')}</CardTitle>
                <CardDescription>{tr('messageTemplatesForQuick')}</CardDescription>
              </CardHeader>
              <CardContent>
                {loadingTemplates ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="h-6 w-6 animate-spin" />
                  </div>
                ) : templates.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8">{tr('noTemplatesYet')}</p>
                ) : (
                  <div className="space-y-4">
                    {templates.slice(0, 5).map((template) => (
                      <div key={template.id} className="flex items-center justify-between">
                        <div>
                          <p className="font-medium">{template.name}</p>
                          <p className="text-sm text-muted-foreground truncate max-w-[300px]">
                            {template.content}
                          </p>
                        </div>
                        <Badge variant={template.isActive ? 'default' : 'secondary'}>
                          {template.isActive ? tr('active') : tr('inactive')}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Templates Tab */}
        <TabsContent value="templates" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>{tr('smsTemplates')}</CardTitle>
                <CardDescription>{tr('createAndManageReusable')}</CardDescription>
              </div>
              <Button
                onClick={() => {
                  setEditingTemplate(null);
                  setTemplateForm({ name: '', content: '', description: '' });
                  setShowTemplateDialog(true);
                }}
              >
                <Plus className="h-4 w-4 mr-2" />
                {tr('newTemplate')}
              </Button>
            </CardHeader>
            <CardContent>
              {loadingTemplates ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
              ) : templates.length === 0 ? (
                <div className="text-center py-12">
                  <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                  <h3 className="text-lg font-medium">{tr('noTemplatesYet')}</h3>
                  <p className="text-muted-foreground mb-4">{tr('createYourFirstSms')}</p>
                  <Button onClick={() => setShowTemplateDialog(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    {tr('createTemplate')}
                  </Button>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tr('name')}</TableHead>
                      <TableHead>{tr('contentPreview')}</TableHead>
                      <TableHead>{tr('status')}</TableHead>
                      <TableHead>{tr('created')}</TableHead>
                      <TableHead className="text-right">{tr('actions')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {templates.map((template) => (
                      <TableRow key={template.id}>
                        <TableCell className="font-medium">{template.name}</TableCell>
                        <TableCell className="max-w-[300px] truncate">{template.content}</TableCell>
                        <TableCell>
                          <Badge variant={template.isActive ? 'default' : 'secondary'}>
                            {template.isActive ? tr('active') : tr('inactive')}
                          </Badge>
                        </TableCell>
                        <TableCell>{formatDate(new Date(template.createdAt), locale)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                setEditingTemplate(template);
                                setTemplateForm({
                                  name: template.name,
                                  content: template.content,
                                  description: template.description || '',
                                });
                                setShowTemplateDialog(true);
                              }}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setDeleteTemplateId(template.id)}
                            >
                              <Trash2 className="h-4 w-4 text-red-500" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Campaigns Tab */}
        <TabsContent value="campaigns" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>{tr('smsCampaigns')}</CardTitle>
                <CardDescription>{tr('bulkSmsCampaignsTargeting')}</CardDescription>
              </div>
              <Button onClick={() => setShowCampaignDialog(true)}>
                <Plus className="h-4 w-4 mr-2" />
                {tr('newCampaign')}
              </Button>
            </CardHeader>
            <CardContent>
              {loadingCampaigns ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
              ) : campaigns.length === 0 ? (
                <div className="text-center py-12">
                  <Users className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                  <h3 className="text-lg font-medium">{tr('noCampaignsYet')}</h3>
                  <p className="text-muted-foreground mb-4">{tr('createACampaignTo')}</p>
                  <Button onClick={() => setShowCampaignDialog(true)}>
                    <Plus className="h-4 w-4 mr-2" />
                    {tr('createCampaign')}
                  </Button>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tr('name')}</TableHead>
                      <TableHead>{tr('template')}</TableHead>
                      <TableHead>{tr('status')}</TableHead>
                      <TableHead>{tr('recipients2')}</TableHead>
                      <TableHead>{tr('sentFailed')}</TableHead>
                      <TableHead>{tr('created')}</TableHead>
                      <TableHead className="text-right">{tr('actions')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {campaigns.map((campaign) => (
                      <TableRow key={campaign.id}>
                        <TableCell className="font-medium">{campaign.name}</TableCell>
                        <TableCell>{campaign.template?.name || tr('customMessage2')}</TableCell>
                        <TableCell>{renderStatusBadge(campaign.status)}</TableCell>
                        <TableCell>{campaign.totalRecipients}</TableCell>
                        <TableCell>
                          <span className="text-green-600">{campaign.sentCount}</span>
                          {' / '}
                          <span className="text-red-600">{campaign.failedCount}</span>
                        </TableCell>
                        <TableCell>
                          {formatDate(new Date(campaign.createdAt), locale, {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              (window.location.href = `/admin/sms-management/campaigns/${campaign.id}`)
                            }
                          >
                            <Eye className="h-4 w-4 mr-1" />
                            {tr('view')}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* History Tab */}
        <TabsContent value="history" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>{tr('smsHistory')}</CardTitle>
                  <CardDescription>{tr('viewAllSentSms')}</CardDescription>
                </div>
                <div className="flex gap-2">
                  {selectedLogs.length > 0 && (
                    <Button variant="outline" onClick={handleResendBulk} disabled={resending}>
                      {resending ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <RefreshCw className="h-4 w-4 mr-2" />
                      )}
                      {tr('resendSelected', { length: selectedLogs.length })}
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => loadLogs(1)}>
                    <RefreshCw className="h-4 w-4 mr-2" />
                    {tr('refresh')}
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Filters */}
              <div className="flex gap-4">
                <div className="flex-1">
                  <div className="relative">
                    <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder={tr('searchByPhoneOr')}
                      className="pl-8"
                      value={logsFilter.search}
                      onChange={(e) => setLogsFilter({ ...logsFilter, search: e.target.value })}
                      onKeyDown={(e) => e.key === 'Enter' && loadLogs(1)}
                    />
                  </div>
                </div>
                <Select
                  value={logsFilter.status}
                  onValueChange={(value) => {
                    setLogsFilter({ ...logsFilter, status: value });
                    setTimeout(() => loadLogs(1), 0);
                  }}
                >
                  <SelectTrigger className="w-[180px]">
                    <SelectValue placeholder={tr('allStatuses')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{tr('allStatuses')}</SelectItem>
                    <SelectItem value="PENDING">{tr('pending')}</SelectItem>
                    <SelectItem value="SENT">{tr('sent')}</SelectItem>
                    <SelectItem value="DELIVERED">{tr('delivered')}</SelectItem>
                    <SelectItem value="FAILED">{tr('failed')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {loadingLogs ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
              ) : smsLogs.length === 0 ? (
                <div className="text-center py-12">
                  <History className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                  <h3 className="text-lg font-medium">{tr('noSmsHistory')}</h3>
                  <p className="text-muted-foreground">{tr('smsMessagesWillAppear')}</p>
                </div>
              ) : (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[40px]">
                          <Checkbox
                            checked={
                              selectedLogs.length ===
                                smsLogs.filter((l) => l.status === 'FAILED').length &&
                              selectedLogs.length > 0
                            }
                            onCheckedChange={(checked) => {
                              if (checked) {
                                setSelectedLogs(
                                  smsLogs.filter((l) => l.status === 'FAILED').map((l) => l.id),
                                );
                              } else {
                                setSelectedLogs([]);
                              }
                            }}
                          />
                        </TableHead>
                        <TableHead>{tr('recipient')}</TableHead>
                        <TableHead>{tr('message')}</TableHead>
                        <TableHead>{tr('product')}</TableHead>
                        <TableHead>{tr('status')}</TableHead>
                        <TableHead>{tr('sentAt')}</TableHead>
                        <TableHead className="text-right">{tr('actions')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {smsLogs.map((log) => (
                        <TableRow key={log.id}>
                          <TableCell>
                            {log.status === 'FAILED' && (
                              <Checkbox
                                checked={selectedLogs.includes(log.id)}
                                onCheckedChange={(checked) => {
                                  if (checked) {
                                    setSelectedLogs([...selectedLogs, log.id]);
                                  } else {
                                    setSelectedLogs(selectedLogs.filter((id) => id !== log.id));
                                  }
                                }}
                              />
                            )}
                          </TableCell>
                          <TableCell>
                            <div>
                              <p className="font-medium">{log.recipientPhone}</p>
                              {log.recipientName && (
                                <p className="text-sm text-muted-foreground">{log.recipientName}</p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="max-w-[300px]">
                            <p className="truncate">{log.messageContent}</p>
                            {log.errorMessage && (
                              <p className="text-sm text-red-500 truncate">{log.errorMessage}</p>
                            )}
                          </TableCell>
                          <TableCell>{log.productName || '-'}</TableCell>
                          <TableCell>{renderStatusBadge(log.status)}</TableCell>
                          <TableCell>
                            {log.sentAt
                              ? formatDate(new Date(log.sentAt), locale, {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '-'}
                          </TableCell>
                          <TableCell className="text-right">
                            {log.status === 'FAILED' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleResendSingle(log.id)}
                              >
                                <RefreshCw className="h-4 w-4 mr-1" />
                                {tr('resend')}
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>

                  {/* Pagination */}
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-muted-foreground">
                      {tr('showingToOfMessages', {
                        value: (logsPagination.page - 1) * logsPagination.pageSize + 1,
                        value2: Math.min(
                          logsPagination.page * logsPagination.pageSize,
                          logsPagination.total,
                        ),
                        total: logsPagination.total,
                      })}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={logsPagination.page === 1}
                        onClick={() => loadLogs(logsPagination.page - 1)}
                      >
                        <ChevronLeft className="h-4 w-4" />
                        {tr('previous')}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={logsPagination.page >= logsPagination.totalPages}
                        onClick={() => loadLogs(logsPagination.page + 1)}
                      >
                        {tr('next')}
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Template Dialog */}
      <Dialog open={showTemplateDialog} onOpenChange={setShowTemplateDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editingTemplate ? tr('editTemplate') : tr('createNewTemplate')}
            </DialogTitle>
            <DialogDescription>{tr('createAReusableSms')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="template-name">{tr('templateName')}</Label>
              <Input
                id="template-name"
                placeholder={tr('eGPaymentReminder')}
                value={templateForm.name}
                onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="template-content">{tr('messageContent')}</Label>
              <Textarea
                id="template-content"
                placeholder={tr('enterYourMessageTemplate')}
                className="min-h-[120px]"
                value={templateForm.content}
                onChange={(e) => setTemplateForm({ ...templateForm, content: e.target.value })}
              />
              <p className="text-sm text-muted-foreground">
                {tr('characters160SmsSegments', {
                  length: templateForm.content.length,
                  value: Math.ceil(templateForm.content.length / 160) || 1,
                })}
              </p>
            </div>
            <div className="space-y-2">
              <Label>{tr('availablePlaceholders')}</Label>
              <div className="flex flex-wrap gap-2">
                {SMS_PLACEHOLDERS.map((placeholder) => (
                  <Button
                    key={placeholder.token}
                    variant="outline"
                    size="sm"
                    onClick={() => insertPlaceholder(placeholder.token)}
                    title={tr(`placeholderHelp.${placeholder.token.replace(/[{}]/g, '')}`)}
                  >
                    {placeholder.token}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="template-description">{tr('descriptionOptional')}</Label>
              <Input
                id="template-description"
                placeholder={tr('briefDescriptionOfWhen')}
                value={templateForm.description}
                onChange={(e) => setTemplateForm({ ...templateForm, description: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{tr('cancel')}</Button>
            </DialogClose>
            <Button onClick={handleSaveTemplate} disabled={savingTemplate}>
              {savingTemplate && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {editingTemplate ? tr('updateTemplate') : tr('createTemplate')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Template Confirmation */}
      <AlertDialog open={!!deleteTemplateId} onOpenChange={() => setDeleteTemplateId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr('deleteTemplate')}</AlertDialogTitle>
            <AlertDialogDescription>{tr('areYouSureYou')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteTemplate}
              className="bg-red-600 hover:bg-red-700"
            >
              {tr('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Campaign Dialog */}
      <Dialog
        open={showCampaignDialog}
        onOpenChange={(open) => {
          setShowCampaignDialog(open);
          if (!open) {
            setPreviewData(null);
          }
        }}
      >
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tr('createSmsCampaign')}</DialogTitle>
            <DialogDescription>{tr('sendBulkSmsTo')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-6">
            {/* Campaign Name */}
            <div className="space-y-2">
              <Label htmlFor="campaign-name">{tr('campaignName')}</Label>
              <Input
                id="campaign-name"
                placeholder={tr('eG30Day')}
                value={campaignForm.name}
                onChange={(e) => setCampaignForm({ ...campaignForm, name: e.target.value })}
              />
            </div>

            <Separator />

            {/* Target Criteria */}
            <div className="space-y-4">
              <Label className="text-base font-semibold">{tr('targetCriteria')}</Label>

              {/* Provider & Product Selection */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>{tr('providers')}</Label>
                  <Select
                    value={campaignForm.targetCriteria.providerIds?.[0] || 'all'}
                    onValueChange={(value) =>
                      setCampaignForm({
                        ...campaignForm,
                        targetCriteria: {
                          ...campaignForm.targetCriteria,
                          providerIds: value === 'all' ? undefined : [value],
                          productIds: undefined,
                        },
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={tr('allProviders')} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{tr('allProviders')}</SelectItem>
                      {providers.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>{tr('products')}</Label>
                  <Select
                    value={campaignForm.targetCriteria.productIds?.[0] || 'all'}
                    onValueChange={(value) =>
                      setCampaignForm({
                        ...campaignForm,
                        targetCriteria: {
                          ...campaignForm.targetCriteria,
                          productIds: value === 'all' ? undefined : [value],
                        },
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={tr('allProducts')} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{tr('allProducts')}</SelectItem>
                      {providers
                        .filter(
                          (p) =>
                            !campaignForm.targetCriteria.providerIds?.length ||
                            campaignForm.targetCriteria.providerIds.includes(p.id),
                        )
                        .flatMap((p) => p.products)
                        .map((prod) => (
                          <SelectItem key={prod.id} value={prod.id}>
                            {prod.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Loan Age / Overdue Days */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>{tr('daysOverdueFrom')}</Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder={tr('eG30')}
                    value={campaignForm.targetCriteria.overdueFrom || ''}
                    onChange={(e) =>
                      setCampaignForm({
                        ...campaignForm,
                        targetCriteria: {
                          ...campaignForm.targetCriteria,
                          overdueFrom: e.target.value ? parseInt(e.target.value) : undefined,
                        },
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>{tr('daysOverdueTo')}</Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder={tr('eG60')}
                    value={campaignForm.targetCriteria.overdueTo || ''}
                    onChange={(e) =>
                      setCampaignForm({
                        ...campaignForm,
                        targetCriteria: {
                          ...campaignForm.targetCriteria,
                          overdueTo: e.target.value ? parseInt(e.target.value) : undefined,
                        },
                      })
                    }
                  />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>{tr('loanAgeDaysFrom')}</Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder={tr('eG0')}
                    value={campaignForm.targetCriteria.loanAgeFrom || ''}
                    onChange={(e) =>
                      setCampaignForm({
                        ...campaignForm,
                        targetCriteria: {
                          ...campaignForm.targetCriteria,
                          loanAgeFrom: e.target.value ? parseInt(e.target.value) : undefined,
                        },
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>{tr('loanAgeDaysTo')}</Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder={tr('eG30')}
                    value={campaignForm.targetCriteria.loanAgeTo || ''}
                    onChange={(e) =>
                      setCampaignForm({
                        ...campaignForm,
                        targetCriteria: {
                          ...campaignForm.targetCriteria,
                          loanAgeTo: e.target.value ? parseInt(e.target.value) : undefined,
                        },
                      })
                    }
                  />
                </div>
              </div>

              {/* Repayment Status */}
              <div className="space-y-2">
                <Label>{tr('repaymentStatus')}</Label>
                <Select
                  value={campaignForm.targetCriteria.repaymentStatus || 'any'}
                  onValueChange={(value: any) =>
                    setCampaignForm({
                      ...campaignForm,
                      targetCriteria: {
                        ...campaignForm.targetCriteria,
                        repaymentStatus: value === 'any' ? undefined : value,
                      },
                    })
                  }
                >
                  <SelectTrigger className="w-[200px]">
                    <SelectValue placeholder={tr('anyStatus')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">{tr('anyStatus')}</SelectItem>
                    <SelectItem value="Unpaid">{tr('unpaid')}</SelectItem>
                    <SelectItem value="Paid">{tr('paid')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Preview Button */}
              <Button variant="outline" onClick={handlePreviewRecipients} disabled={previewLoading}>
                {previewLoading ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Eye className="h-4 w-4 mr-2" />
                )}
                {tr('previewRecipients')}
              </Button>

              {/* Preview Results */}
              {previewData && (
                <Card>
                  <CardHeader className="py-3">
                    <CardTitle className="text-sm">
                      {tr('borrowersMatchCriteria', { count: previewData.count })}
                    </CardTitle>
                  </CardHeader>
                  {previewData.preview.length > 0 && (
                    <CardContent className="py-0 pb-3">
                      <ScrollArea className="h-[150px]">
                        <div className="space-y-2">
                          {previewData.preview.map((item, idx) => (
                            <div key={idx} className="text-sm flex justify-between">
                              <span>{item.borrowerId}</span>
                              <span className="text-muted-foreground">{item.productName}</span>
                              <span className="text-muted-foreground">
                                {tr('daysOverdue', { daysOverdue: item.daysOverdue })}
                              </span>
                            </div>
                          ))}
                        </div>
                      </ScrollArea>
                    </CardContent>
                  )}
                </Card>
              )}
            </div>

            <Separator />

            {/* Message */}
            <div className="space-y-4">
              <Label className="text-base font-semibold">{tr('message')}</Label>

              <div className="space-y-2">
                <Label>{tr('useTemplate')}</Label>
                <Select
                  value={campaignForm.templateId || 'none'}
                  onValueChange={(value) =>
                    setCampaignForm({
                      ...campaignForm,
                      templateId: (value === 'none' ? undefined : value) as string,
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={tr('selectATemplateOptional')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{tr('noTemplateCustomMessage')}</SelectItem>
                    {templates
                      .filter((t) => t.isActive)
                      .map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>

              {(!campaignForm.templateId || campaignForm.templateId === 'none') && (
                <div className="space-y-2">
                  <Label>{tr('customMessage')}</Label>
                  <Textarea
                    placeholder={tr('enterYourMessage')}
                    className="min-h-[100px]"
                    value={campaignForm.customMessage}
                    onChange={(e) =>
                      setCampaignForm({ ...campaignForm, customMessage: e.target.value })
                    }
                  />
                  <div className="flex flex-wrap gap-1">
                    {SMS_PLACEHOLDERS.slice(0, 5).map((p) => (
                      <Button
                        key={p.token}
                        variant="ghost"
                        size="sm"
                        className="h-6 text-xs"
                        onClick={() =>
                          setCampaignForm({
                            ...campaignForm,
                            customMessage: campaignForm.customMessage + p.token,
                          })
                        }
                      >
                        {p.token}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <Separator />

            {/* Schedule */}
            <div className="space-y-4">
              <Label className="text-base font-semibold">{tr('schedule')}</Label>

              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    id="immediate"
                    name="scheduleType"
                    checked={campaignForm.scheduleType === 'IMMEDIATE'}
                    onChange={() =>
                      setCampaignForm({
                        ...campaignForm,
                        scheduleType: 'IMMEDIATE',
                        scheduledAt: undefined,
                      })
                    }
                  />
                  <Label htmlFor="immediate" className="font-normal cursor-pointer">
                    {tr('sendImmediately')}
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    id="scheduled"
                    name="scheduleType"
                    checked={campaignForm.scheduleType === 'SCHEDULED'}
                    onChange={() => setCampaignForm({ ...campaignForm, scheduleType: 'SCHEDULED' })}
                  />
                  <Label htmlFor="scheduled" className="font-normal cursor-pointer">
                    {tr('scheduleForLater')}
                  </Label>
                </div>
              </div>

              {campaignForm.scheduleType === 'SCHEDULED' && (
                <div className="flex gap-4">
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className="w-[200px] justify-start text-left font-normal"
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {campaignForm.scheduledAt
                          ? formatDate(campaignForm.scheduledAt, locale, { dateStyle: 'long' })
                          : tr('pickADate')}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar
                        mode="single"
                        selected={campaignForm.scheduledAt}
                        onSelect={(date) => setCampaignForm({ ...campaignForm, scheduledAt: date })}
                        initialFocus
                        disabled={(date) => date < new Date()}
                      />
                    </PopoverContent>
                  </Popover>
                  <Input
                    type="time"
                    className="w-[150px]"
                    onChange={(e) => {
                      if (campaignForm.scheduledAt && e.target.value) {
                        const [hours, minutes] = e.target.value.split(':');
                        const newDate = new Date(campaignForm.scheduledAt);
                        newDate.setHours(parseInt(hours!), parseInt(minutes!));
                        setCampaignForm({ ...campaignForm, scheduledAt: newDate });
                      }
                    }}
                  />
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{tr('cancel')}</Button>
            </DialogClose>
            <Button onClick={handleCreateCampaign} disabled={savingCampaign}>
              {savingCampaign && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {campaignForm.scheduleType === 'IMMEDIATE' ? tr('sendNow') : tr('scheduleCampaign')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Quick Send Dialog */}
      <Dialog open={showQuickSendDialog} onOpenChange={setShowQuickSendDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr('quickSendSms')}</DialogTitle>
            <DialogDescription>{tr('sendASingleSms')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="quick-phone">{tr('phoneNumber')}</Label>
              <Input
                id="quick-phone"
                placeholder={tr('eG0912345678')}
                value={quickSendForm.phone}
                onChange={(e) => setQuickSendForm({ ...quickSendForm, phone: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>{tr('useTemplate')}</Label>
              <Select
                value={quickSendForm.templateId || 'none'}
                onValueChange={(value) => {
                  const template = templates.find((t) => t.id === value);
                  setQuickSendForm({
                    ...quickSendForm,
                    templateId: (value === 'none' ? undefined : value) as string,
                    message: template?.content || quickSendForm.message,
                  });
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder={tr('selectATemplateOptional')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{tr('noTemplate')}</SelectItem>
                  {templates
                    .filter((t) => t.isActive)
                    .map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="quick-message">{tr('message2')}</Label>
              <Textarea
                id="quick-message"
                placeholder={tr('enterYourMessage')}
                className="min-h-[100px]"
                value={quickSendForm.message}
                onChange={(e) => setQuickSendForm({ ...quickSendForm, message: e.target.value })}
              />
              <p className="text-sm text-muted-foreground">
                {tr('characters160', { length: quickSendForm.message.length })}
              </p>
            </div>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{tr('cancel')}</Button>
            </DialogClose>
            <Button onClick={handleQuickSend} disabled={sendingQuickSms}>
              {sendingQuickSms ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Send className="h-4 w-4 mr-2" />
              )}
              {tr('sendSms')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
