'use client';

import { useLocale, useTranslations } from 'next-intl';
import { History, Loader2, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/shadcn/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/shadcn/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/shadcn/table';
import { usePolicyVersion, usePolicyVersions } from '../../hooks/use-onboarding-admin';
import { policyDiff } from '../../lib/policy-diff';
import type { RegistrationPolicy } from '../../lib/policy';
import { PolicyDiffList } from './policy-diff-list';
import { formatDateTime } from './shared';

/** Published versions: who made and approved each, what changed, and starting a change from one. */
export function HistoryPanel({
  current,
  readOnly,
  onRestore,
}: Readonly<{
  current: RegistrationPolicy;
  readOnly: boolean;
  onRestore: (policy: RegistrationPolicy, version: number) => void;
}>) {
  const locale = useLocale();
  const tm = useTranslations('merchantOnboarding');
  const t = useTranslations('merchantOnboarding.historyPanel');
  const versions = usePolicyVersions();
  const [opened, setOpened] = useState<number | null>(null);
  const version = usePolicyVersion(opened);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('versions')}</CardTitle>
        <CardDescription>{t('everyApprovedChangeIs')}</CardDescription>
      </CardHeader>
      <CardContent>
        {versions.isLoading ? (
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
        ) : !versions.data?.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t('nothingPublishedYetThe')}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('version')}</TableHead>
                <TableHead>{t('published')}</TableHead>
                <TableHead>{t('madeBy')}</TableHead>
                <TableHead>{t('approvedBy')}</TableHead>
                <TableHead>{t('whatChanged')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.data.map((v, index) => (
                <TableRow key={v.version}>
                  <TableCell className="font-medium">
                    {v.version}
                    {index === 0 ? (
                      <span className="ml-2 text-xs text-emerald-700">{t('inForce')}</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(v.publishedAt, locale)}
                  </TableCell>
                  <TableCell>{v.publishedByName ?? '—'}</TableCell>
                  <TableCell>{v.approvedByName ?? '—'}</TableCell>
                  <TableCell className="max-w-sm text-sm text-muted-foreground">
                    {v.note ?? '—'}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => setOpened(v.version)}>
                      <History className="mr-1 h-4 w-4" /> {t('compare')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <Dialog open={opened != null} onOpenChange={(open) => (open ? undefined : setOpened(null))}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('version2', { opened: opened ?? '' })}</DialogTitle>
            <DialogDescription>{t('whatTheVersionIn')}</DialogDescription>
          </DialogHeader>
          {version.isLoading || !version.data ? (
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
          ) : (
            <PolicyDiffList changes={policyDiff(version.data.config, current, tm, locale)} />
          )}
          <DialogFooter>
            {!readOnly && version.data ? (
              <Button
                variant="outline"
                onClick={() => {
                  onRestore(version.data.config, version.data.version);
                  setOpened(null);
                }}
              >
                <RotateCcw className="mr-1 h-4 w-4" /> {t('startAChangeFrom')}
              </Button>
            ) : null}
            <Button onClick={() => setOpened(null)}>{t('close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
