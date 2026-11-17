'use client';

/* Moved from gebeya/src/components/loan/account-selector.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Check, Landmark, Loader2, RefreshCw } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { Pill, Skeleton, ToneIcon } from '@/features/borrower-portal/components/mini/ui';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
type ExternalAccount = {
  AccountNumber: number | string;
  Name: string;
  Status?: string;
};

type PhoneAccount = {
  id: string;
  phoneNumber: string;
  accountNumber: string;
  customerName?: string | null;
  isActive: boolean;
};

type Props = {
  phoneNumber: string;
  onSelected?: (account: PhoneAccount) => void;
};

export default function AccountSelector({ phoneNumber, onSelected }: Props) {
  const t = useTranslations('borrowerPortal.accountSelector');
  const [externalAccounts, setExternalAccounts] = useState<ExternalAccount[] | null>(null);
  const [associations, setAssociations] = useState<PhoneAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // The account being saved or switched to, for its spinner.
  const [working, setWorking] = useState<string | null>(null);

  useEffect(() => {
    if (!phoneNumber) return;
    fetchAssociations();
    fetchExternalAccounts();
  }, [phoneNumber]);

  async function fetchExternalAccounts() {
    setError(null);
    setExternalAccounts(null);
    try {
      const res = await bffFetch('/api/loan-accounts', {
        method: 'POST',
        body: JSON.stringify({ phoneNumber }),
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        const txt = await res.text();
        console.warn(`[AccountSelector] external service returned ${res.status} ${txt}`);
        setError(t('externalServiceError', { status: res.status, txt }));
        setExternalAccounts([]);
        return;
      }
      const data = await res.json();
      // upstream returns { details: [...] }
      const list = data?.details ?? [];
      setExternalAccounts(list);
    } catch (err: any) {
      console.error('[AccountSelector] fetchExternalAccounts error', err);
      setError(String(err?.message ?? err));
      setExternalAccounts([]);
    }
  }

  async function fetchAssociations() {
    try {
      const url = `/api/phone-accounts?phoneNumber=${encodeURIComponent(phoneNumber)}`;
      const res = await bffFetch(url);
      if (!res.ok) return;
      const items = await res.json();
      setAssociations(items);
      const active = items.find((i: PhoneAccount) => i.isActive);
      if (active) setSelected(active.accountNumber);
    } catch (err) {
      console.error('[AccountSelector] fetchAssociations error', err);
      // ignore
    }
  }

  async function handleSave(accountNumber: string, customerName?: string) {
    setLoading(true);
    setWorking(accountNumber);
    setError(null);
    try {
      const res = await bffFetch('/api/phone-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber,
          accountNumber,
          customerName,
          isActive: true,
        }),
      });
      if (!res.ok) {
        const txt = await res.text();
        console.warn(`[AccountSelector] save failed ${res.status} ${txt}`);
        setError(t('saveFailed', { status: res.status, txt }));
        return;
      }
      const saved = await res.json();
      // refresh
      await fetchAssociations();
      setSelected(saved.accountNumber);
      // The parent's onSelected calls /api/phone-accounts/fetch-customer, which also
      // refreshes the account's statement figures in the background.
      onSelected?.(saved);
    } catch (err: any) {
      console.error('[AccountSelector] handleSave error', err);
      setError(String(err?.message ?? err));
    } finally {
      setLoading(false);
      setWorking(null);
    }
  }

  async function handleSetActive(accountNumber: string) {
    setLoading(true);
    setWorking(accountNumber);
    try {
      const res = await bffFetch('/api/phone-accounts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber, accountNumber }),
      });
      if (!res.ok) {
        console.warn(`[AccountSelector] setActive failed ${res.status}`);
        setError(t('setActiveFailed', { status: res.status }));
      } else {
        const updated = await res.json();
        await fetchAssociations();
        setSelected(updated.accountNumber);
        onSelected?.(updated);
      }
    } catch (err: any) {
      console.error('[AccountSelector] handleSetActive error', err);
      setError(String(err?.message ?? err));
    } finally {
      setLoading(false);
      setWorking(null);
    }
  }

  // Saved accounts the bank did not list this time stay choosable.
  const listed = new Set((externalAccounts ?? []).map((ea) => String(ea.AccountNumber)));
  const savedOnly = associations.filter((a) => !listed.has(a.accountNumber));

  const row = (
    accountNumber: string,
    name: string | null | undefined,
    note: string | null,
    onChoose: () => void,
  ) => {
    const associated = associations.find((s) => s.accountNumber === accountNumber);
    const inUse = Boolean(associated?.isActive) || selected === accountNumber;
    return (
      <li key={accountNumber}>
        <button
          type="button"
          onClick={onChoose}
          disabled={loading || inUse}
          aria-pressed={inUse}
          className={cn(
            'mini-pressable flex w-full items-center gap-3 rounded-2xl bg-white p-3.5 text-left ring-1 ring-inset',
            inUse ? 'ring-2 ring-emerald-600' : 'ring-stone-200 hover:bg-stone-50',
            loading && !inUse && 'opacity-60',
          )}
        >
          <ToneIcon tone={inUse ? 'green' : 'neutral'}>
            <Landmark className="h-[18px] w-[18px]" />
          </ToneIcon>
          <span className="min-w-0 flex-1">
            <span className="block font-mono text-[15px] font-semibold tracking-wide text-stone-900">
              {accountNumber}
            </span>
            <span className="block truncate text-[13px] text-stone-500">
              {[name, note].filter(Boolean).join(' · ') || t('nibAccount')}
            </span>
          </span>
          {working === accountNumber ? (
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-stone-500" />
          ) : inUse ? (
            <Pill tone="green">
              <Check className="h-3 w-3" />
              {t('inUse')}
            </Pill>
          ) : (
            <span className="shrink-0 text-sm font-semibold text-shop-deeper">{t('use')}</span>
          )}
        </button>
      </li>
    );
  };

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-stone-500">
        {t('nibAccountsRegisteredTo')}{' '}
        <span className="font-semibold text-stone-800">{phoneNumber}</span>
      </p>

      {error && (
        <div className="rounded-2xl bg-red-50 p-3.5 text-sm text-red-800">
          <p className="font-semibold">{t('weCouldnTFinish')}</p>
          <p className="mt-0.5 line-clamp-2 break-all text-xs text-red-700/80">{error}</p>
          <button
            type="button"
            onClick={() => {
              fetchAssociations();
              fetchExternalAccounts();
            }}
            className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-red-800 underline-offset-2 hover:underline"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t('tryAgain')}
          </button>
        </div>
      )}

      {externalAccounts === null ? (
        <div className="space-y-2" aria-label={t('loadingAccounts')}>
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-[68px] rounded-2xl" />
          ))}
        </div>
      ) : externalAccounts.length === 0 && savedOnly.length === 0 ? (
        !error && (
          <p className="rounded-2xl border border-dashed border-stone-200 bg-white px-4 py-6 text-center text-sm text-stone-500">
            {t('noNibAccountsWere')}
          </p>
        )
      ) : (
        <ul className="space-y-2">
          {externalAccounts.map((ea) => {
            const accNum = String(ea.AccountNumber);
            const associated = associations.find((s) => s.accountNumber === accNum);
            return row(accNum, ea.Name, ea.Status ?? null, () =>
              associated ? handleSetActive(accNum) : handleSave(accNum, ea.Name),
            );
          })}
          {savedOnly.map((a) =>
            row(a.accountNumber, a.customerName, t('saved'), () =>
              handleSetActive(a.accountNumber),
            ),
          )}
        </ul>
      )}
    </div>
  );
}
