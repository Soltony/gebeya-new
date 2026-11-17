'use client';

/* Moved from gebeya/src/app/admin/data-export/page.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import React, { useState } from 'react';
import { useRequirePermission } from '@/shared/gebeya/hooks/use-require-permission';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from '@/shared/shadcn/card';
import { Button } from '@/shared/shadcn/button';
import { Download, Loader2 } from 'lucide-react';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import { saveAs } from 'file-saver';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
export default function DataExportPage() {
  const t = useTranslations('reports.dataExportPage');
  useRequirePermission('reports');
  const [isLoading, setIsLoading] = useState(false);
  const { toast } = useToast();

  const handleDownload = async () => {
    setIsLoading(true);
    try {
      const response = await bffFetch('/api/borrowers/export');
      if (!response.ok) {
        throw new Error(t('failedToDownloadFile'));
      }
      const blob = await response.blob();
      saveAs(blob, 'borrower_data.xlsx');

      toast({
        title: t('downloadStarted'),
        description: t('yourFileIsBeing'),
      });
    } catch (error) {
      toast({
        title: t('error'),
        description: t('couldNotDownloadThe'),
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <h2 className="text-3xl font-bold tracking-tight">{t('dataExport')}</h2>
      <Card>
        <CardHeader>
          <CardTitle>{t('exportBorrowerData')}</CardTitle>
          <CardDescription>{t('clickTheButtonBelow')}</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">{t('thisWillGenerateAn')}</p>
        </CardContent>
        <CardFooter>
          <Button onClick={handleDownload} disabled={isLoading}>
            {isLoading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-2 h-4 w-4" />
            )}
            {t('downloadExcelFile')}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
