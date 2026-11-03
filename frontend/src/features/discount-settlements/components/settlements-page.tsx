'use client';

import { ChevronDown, Info, Loader2, ReceiptText, Send } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { usePermissions } from '@/features/auth/components/permissions-provider';
import { Button } from '@/shared/shadcn/button';
import { Card } from '@/shared/shadcn/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/shadcn/collapsible';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { useOverview, type Period } from '../hooks/use-settlements';
import { errorMessage } from '../lib/format';
import type { SettlementStatus } from '../types';
import { LinesTab, type LineFilters } from './lines-tab';
import { OverviewTab } from './overview-tab';
import { PrepareDialog } from './prepare-dialog';
import { SettlementSheet } from './settlement-sheet';
import { SettlementsTab } from './settlements-tab';

type Tab = 'overview' | 'discounts' | 'settlements';

/** The process, as the people running it should know it. */
function HowItWorks({ merchantUser }: Readonly<{ merchantUser: boolean }>) {
  return (
    <Collapsible>
      <Card>
        <CollapsibleTrigger className="flex w-full items-center gap-2 p-4 text-left text-sm font-medium">
          <Info className="h-4 w-4 text-muted-foreground" />
          How bank discounts are settled
          <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ol className="list-decimal space-y-1.5 px-9 pb-4 text-sm text-muted-foreground">
            <li>
              Every order records the bank discounts it got. The customer pays less, so the bank
              owes the merchant that amount.
            </li>
            <li>
              A discount becomes <strong>due</strong> once its order is delivered. Cancelled orders
              owe nothing; a delivered order can no longer be cancelled.
            </li>
            <li>
              <strong>Prepare</strong> settlements daily, weekly or monthly: one per merchant, with
              every due discount on orders placed up to the cut-off day. Late deliveries go into the
              next one, so nothing is missed.
            </li>
            <li>
              A <strong>second person approves</strong> each settlement (never the one who prepared
              it). Approved settlements are the business team’s list to pay.
            </li>
            <li>
              The business team transfers the amount from core banking, then{' '}
              <strong>records the transfer reference</strong>. A discount sits in one settlement
              only and a transfer reference is recorded once, so nothing is paid twice.
            </li>
            <li>A settlement can be voided until it is paid; its discounts become due again.</li>
            {merchantUser ? (
              <li>
                You see your own shop’s figures and settlements, and can download each statement.
              </li>
            ) : null}
          </ol>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
}

/** Marketplace › Discount settlements: what the bank owes merchants for its discounts, and what it paid. */
export function SettlementsPage() {
  const { can } = usePermissions();
  const [tab, setTab] = useState<Tab>('overview');
  const [period, setPeriod] = useState<Period>({});
  const [lineFilters, setLineFilters] = useState<LineFilters>({ view: 'FUNDED' });
  const [status, setStatus] = useState<SettlementStatus | 'ALL'>('PENDING_APPROVAL');
  const [openId, setOpenId] = useState<string | null>(null);
  const [prepare, setPrepare] = useState<{ merchantId?: string } | null>(null);
  const overview = useOverview(period);

  if (overview.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center p-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!overview.data) {
    return (
      <div className="flex-1 space-y-3 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">Discount settlements</h2>
        <p className="text-destructive">{errorMessage(overview.error)}</p>
        <Button variant="outline" onClick={() => overview.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const data = overview.data;
  const { access } = data;
  const awaiting = data.settlements.PENDING_APPROVAL?.count ?? 0;
  const toPay = data.settlements.APPROVED?.count ?? 0;

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Discount settlements</h2>
          <p className="max-w-3xl text-muted-foreground">
            {access.merchantUser
              ? 'What the bank owes you for the discounts it funds on your orders, and what it has paid.'
              : 'Every discount the bank funds, what it owes each merchant, what it has paid and what is outstanding.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('discounts:read') || can('merchants:read') ? (
            <Button variant="outline" asChild>
              <Link href="/admin/discounts">
                <ReceiptText className="mr-1 h-4 w-4" /> Discounts
              </Link>
            </Button>
          ) : null}
          {access.prepare ? (
            <Button onClick={() => setPrepare({})}>
              <Send className="mr-1 h-4 w-4" /> Prepare settlements
            </Button>
          ) : null}
        </div>
      </div>

      <HowItWorks merchantUser={access.merchantUser} />

      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="discounts">Discounted purchases</TabsTrigger>
          <TabsTrigger value="settlements" className="gap-1.5">
            Settlements
            {awaiting + toPay > 0 ? (
              <span className="rounded-full bg-primary/15 px-1.5 text-xs tabular-nums">
                {awaiting + toPay}
              </span>
            ) : null}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4">
          <OverviewTab
            data={data}
            loading={overview.isFetching}
            period={period}
            onPeriod={setPeriod}
            onShowLines={(filters) => {
              setLineFilters({ ...period, ...filters });
              setTab('discounts');
            }}
            onShowSettlements={(next) => {
              setStatus(next);
              setTab('settlements');
            }}
            onPrepare={(merchantId) => setPrepare({ merchantId })}
          />
        </TabsContent>
        <TabsContent value="discounts" className="mt-4">
          <LinesTab
            filters={lineFilters}
            onFilters={setLineFilters}
            overview={data}
            onOpenSettlement={setOpenId}
          />
        </TabsContent>
        <TabsContent value="settlements" className="mt-4">
          <SettlementsTab status={status} onStatus={setStatus} onOpen={setOpenId} />
        </TabsContent>
      </Tabs>

      <SettlementSheet id={openId} onClose={() => setOpenId(null)} />
      {access.prepare ? (
        <PrepareDialog
          open={!!prepare}
          merchantId={prepare?.merchantId}
          onOpenChange={(open) => !open && setPrepare(null)}
        />
      ) : null}
    </div>
  );
}
