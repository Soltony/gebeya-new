'use client';

/* Moved from gebeya/src/app/admin/merchants-approvals/client.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { Badge } from '@/shared/shadcn/badge';
import { Button } from '@/shared/shadcn/button';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { Eye, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useCodeLabel, useDates } from '@/shared/gebeya/hooks/use-labels';
import { ONBOARDING_ENTITY_LABELS } from '@/features/merchant-onboarding/components/admin/onboarding-change-view';

interface ChangeRow {
  id: string;
  entityType: string;
  entityId: string | null;
  changeType: string;
  payload: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  createdBy: { id: string; fullName: string | null; email: string | null } | null;
}

export function MerchantApprovalsClient({ changes: initial }: { changes: ChangeRow[] }) {
  const t = useTranslations('changeRequests.merchantsApprovalsClient');
  const codeLabel = useCodeLabel();
  const dates = useDates();
  useRequirePermission('merchants-approvals');
  const router = useRouter();
  const [changes] = useState(initial);

  const getPayloadSummary = (c: ChangeRow) => {
    try {
      const p = JSON.parse(c.payload);
      return p?.created?.name || p?.updated?.name || p?.name || '—';
    } catch {
      return '—';
    }
  };

  const getEntityLabel = (entityType: string) => {
    switch (entityType) {
      case 'Merchant':
      case 'MerchantItem':
      case 'MerchantDiscountRule':
      case 'MerchantLocation':
      case 'MerchantApplication':
      case 'MerchantRegistrationPolicy':
        return t(`entityName.${entityType}`);
      default:
        return ONBOARDING_ENTITY_LABELS[entityType] ?? entityType;
    }
  };

  const getChangeTypeColor = (ct: string) => {
    switch (ct) {
      case 'CREATE':
        return 'bg-emerald-100 text-emerald-800 border-emerald-300';
      case 'UPDATE':
        return 'bg-blue-100 text-blue-800 border-blue-300';
      case 'DELETE':
        return 'bg-red-100 text-red-800 border-red-300';
      default:
        return '';
    }
  };

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <h2 className="text-3xl font-bold tracking-tight">{t('merchantPendingApprovals')}</h2>
      <Card>
        <CardHeader>
          <CardTitle>{t('changeRequests')}</CardTitle>
          <CardDescription>{t('reviewAndApproveOr')}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('action')}</TableHead>
                <TableHead>{t('entity')}</TableHead>
                <TableHead>{t('name')}</TableHead>
                <TableHead>{t('requestedBy')}</TableHead>
                <TableHead>{t('date')}</TableHead>
                <TableHead>{t('status')}</TableHead>
                <TableHead className="text-right">{t('actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {changes.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                    {t('noPendingApprovals')}
                  </TableCell>
                </TableRow>
              )}
              {changes.map((c) => (
                <TableRow
                  key={c.id}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => router.push(`/admin/merchants-approvals/${c.id}`)}
                >
                  <TableCell>
                    <Badge className={getChangeTypeColor(c.changeType)}>
                      {codeLabel(c.changeType)}
                    </Badge>
                  </TableCell>
                  <TableCell>{getEntityLabel(c.entityType)}</TableCell>
                  <TableCell className="font-medium">{getPayloadSummary(c)}</TableCell>
                  <TableCell>{c.createdBy?.fullName || c.createdBy?.email || '—'}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {dates.relative(c.createdAt)}
                  </TableCell>
                  <TableCell>
                    <Badge>{codeLabel(c.status)}</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      href={`/admin/merchants-approvals/${c.id}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button variant="outline" size="sm" className="gap-2">
                        <Eye className="h-4 w-4" /> {t('review')}
                      </Button>
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
