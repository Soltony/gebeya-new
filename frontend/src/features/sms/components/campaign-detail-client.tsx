'use client';

/* Moved from gebeya/src/app/admin/sms-management/campaigns/[id]/campaign-detail-client.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import { Badge } from '@/shared/shadcn/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Progress } from '@/shared/shadcn/progress';
import {
  ArrowLeft,
  Calendar,
  Users,
  CheckCircle,
  XCircle,
  Clock,
  Loader2,
  RefreshCw,
  FileText,
} from 'lucide-react';
import { format } from 'date-fns';
import type {
  SmsCampaign,
  SmsLog,
  SmsCampaignTargetCriteria,
  SmsStatus,
  SmsCampaignStatus,
} from '@/shared/gebeya/lib/types';
import { useToast } from '@/shared/gebeya/hooks/use-toast';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { formatDate } from '@/shared/lib/format';
import { useCodeLabel } from '@/shared/gebeya/hooks/use-labels';
interface CampaignDetailClientProps {
  campaign: SmsCampaign & {
    smsLogs: SmsLog[];
  };
}

export function CampaignDetailClient({ campaign: initialCampaign }: CampaignDetailClientProps) {
  const codeLabel = useCodeLabel();
  const locale = useLocale();
  const t = useTranslations('sms.campaignDetailClient');
  const router = useRouter();
  const { toast } = useToast();
  const [campaign, setCampaign] = useState(initialCampaign);
  const [refreshing, setRefreshing] = useState(false);

  const refreshCampaign = async () => {
    setRefreshing(true);
    try {
      const res = await bffFetch(`/api/sms/campaigns/${campaign.id}`);
      if (!res.ok) throw new Error(t('failedToRefresh'));
      const data = await res.json();
      setCampaign(data);
    } catch (error) {
      toast({
        title: t('error'),
        description: t('failedToRefreshCampaign'),
        variant: 'destructive',
      });
    } finally {
      setRefreshing(false);
    }
  };

  const handleResendFailed = async (logId: string) => {
    try {
      const res = await bffFetch(`/api/sms/logs/${logId}/resend`, { method: 'POST' });
      if (!res.ok) throw new Error(t('failedToResend'));
      toast({ title: t('success'), description: t('smsResentSuccessfully') });
      refreshCampaign();
    } catch (error) {
      toast({ title: t('error'), description: t('failedToResendSms'), variant: 'destructive' });
    }
  };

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

  const progressPercent =
    campaign.totalRecipients > 0
      ? Math.round(((campaign.sentCount + campaign.failedCount) / campaign.totalRecipients) * 100)
      : 0;

  const criteria = campaign.targetCriteria as SmsCampaignTargetCriteria;

  return (
    <div className="container mx-auto py-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="ghost" onClick={() => router.push('/admin/sms-management')}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t('back')}
          </Button>
          <div>
            <h1 className="text-2xl font-bold">{campaign.name}</h1>
            <p className="text-muted-foreground">{t('campaignDetails')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {renderStatusBadge(campaign.status)}
          <Button variant="outline" size="sm" onClick={refreshCampaign} disabled={refreshing}>
            {refreshing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
          </Button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{t('totalRecipients')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold flex items-center gap-2">
              <Users className="h-5 w-5 text-muted-foreground" />
              {campaign.totalRecipients}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{t('sent')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600 flex items-center gap-2">
              <CheckCircle className="h-5 w-5" />
              {campaign.sentCount}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{t('delivered')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600 flex items-center gap-2">
              <CheckCircle className="h-5 w-5" />
              {campaign.deliveredCount}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{t('failed')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600 flex items-center gap-2">
              <XCircle className="h-5 w-5" />
              {campaign.failedCount}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Progress */}
      {campaign.status === 'PROCESSING' && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{t('progress')}</CardTitle>
          </CardHeader>
          <CardContent>
            <Progress value={progressPercent} className="h-3" />
            <p className="text-sm text-muted-foreground mt-2">
              {t('ofProcessed', {
                value: campaign.sentCount + campaign.failedCount,
                totalRecipients: campaign.totalRecipients,
                progressPercent,
              })}
            </p>
          </CardContent>
        </Card>
      )}

      {/* Campaign Details */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('campaignInformation')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-sm text-muted-foreground">{t('template')}</p>
                <p className="font-medium">{campaign.template?.name || t('customMessage')}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">{t('scheduleType')}</p>
                <p className="font-medium">{campaign.scheduleType}</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">{t('createdAt')}</p>
                <p className="font-medium">
                  {formatDate(new Date(campaign.createdAt), locale, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
              </div>
              {campaign.scheduledAt && (
                <div>
                  <p className="text-sm text-muted-foreground">{t('scheduledFor')}</p>
                  <p className="font-medium">
                    {formatDate(new Date(campaign.scheduledAt), locale, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </p>
                </div>
              )}
              {campaign.startedAt && (
                <div>
                  <p className="text-sm text-muted-foreground">{t('startedAt')}</p>
                  <p className="font-medium">
                    {formatDate(new Date(campaign.startedAt), locale, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </p>
                </div>
              )}
              {campaign.completedAt && (
                <div>
                  <p className="text-sm text-muted-foreground">{t('completedAt')}</p>
                  <p className="font-medium">
                    {formatDate(new Date(campaign.completedAt), locale, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('targetCriteria')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {criteria.providerIds?.length && (
              <div>
                <span className="text-sm text-muted-foreground">{t('providers')} </span>
                <span className="font-medium">{criteria.providerIds.join(', ')}</span>
              </div>
            )}
            {criteria.productIds?.length && (
              <div>
                <span className="text-sm text-muted-foreground">{t('products')} </span>
                <span className="font-medium">{criteria.productIds.join(', ')}</span>
              </div>
            )}
            {(criteria.overdueFrom !== undefined || criteria.overdueTo !== undefined) && (
              <div>
                <span className="text-sm text-muted-foreground">{t('daysOverdue')} </span>
                <span className="font-medium">
                  {criteria.overdueFrom ?? '0'} - {criteria.overdueTo ?? '∞'}
                </span>
              </div>
            )}
            {(criteria.loanAgeFrom !== undefined || criteria.loanAgeTo !== undefined) && (
              <div>
                <span className="text-sm text-muted-foreground">{t('loanAgeDays')} </span>
                <span className="font-medium">
                  {criteria.loanAgeFrom ?? '0'} - {criteria.loanAgeTo ?? '∞'}
                </span>
              </div>
            )}
            {criteria.repaymentStatus && (
              <div>
                <span className="text-sm text-muted-foreground">{t('repaymentStatus')} </span>
                <span className="font-medium">{codeLabel(criteria.repaymentStatus)}</span>
              </div>
            )}
            {Object.keys(criteria).length === 0 && (
              <p className="text-muted-foreground">{t('allLoansNoFilters')}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Message Content */}
      {campaign.customMessage && (
        <Card>
          <CardHeader>
            <CardTitle>{t('messageContent')}</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="whitespace-pre-wrap bg-muted p-4 rounded-md text-sm">
              {campaign.customMessage}
            </pre>
          </CardContent>
        </Card>
      )}

      {/* SMS Logs */}
      <Card>
        <CardHeader>
          <CardTitle>{t('smsLogLast100')}</CardTitle>
          <CardDescription>{t('individualMessageDeliveryStatus')}</CardDescription>
        </CardHeader>
        <CardContent>
          {campaign.smsLogs?.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">{t('noSmsLogsYet')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('recipient')}</TableHead>
                  <TableHead>{t('messagePreview')}</TableHead>
                  <TableHead>{t('status')}</TableHead>
                  <TableHead>{t('sentAt')}</TableHead>
                  <TableHead className="text-right">{t('actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaign.smsLogs?.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell>
                      <p className="font-medium">{log.recipientPhone}</p>
                      {log.recipientName && (
                        <p className="text-sm text-muted-foreground">{log.recipientName}</p>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[300px]">
                      <p className="truncate">{log.messageContent}</p>
                      {log.errorMessage && (
                        <p className="text-sm text-red-500 truncate">{log.errorMessage}</p>
                      )}
                    </TableCell>
                    <TableCell>{renderStatusBadge(log.status)}</TableCell>
                    <TableCell>
                      {log.sentAt ? format(new Date(log.sentAt), 'HH:mm:ss') : '-'}
                    </TableCell>
                    <TableCell className="text-right">
                      {log.status === 'FAILED' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleResendFailed(log.id)}
                        >
                          <RefreshCw className="h-4 w-4 mr-1" />
                          {t('resend')}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
