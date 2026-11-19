'use client';

/* Moved from gebeya/src/components/dashboard/dashboard-client.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import type {
  LoanDetails,
  LoanProvider,
  LoanProduct,
  TermsAndConditions,
  Tax,
} from '@/shared/gebeya/lib/types';
import { IconDisplay } from '@/shared/gebeya/components/icons';
import { ChevronRight, Eye, EyeOff, History, Landmark, Loader2 } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { ProductCard } from '@/features/borrower-portal/components/loan/product-card';
import { RepaymentDialog } from '@/features/borrower-portal/components/loan/repayment-dialog';
import { EarnLink } from '@/features/referral-points/components/earn/earn-link';
import { checkLoanEligibility } from '@/features/borrower-portal/lib/eligibility-client';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import AccountSelector from '@/features/borrower-portal/components/loan/account-selector';
import { Checkbox } from '@/shared/shadcn/checkbox';
import {
  MiniHeader,
  MiniTabBar,
  miniHref,
  tabHref,
} from '@/features/borrower-portal/components/mini/mini-shell';
import {
  btn,
  card,
  EmptyState,
  firstImage,
  inkOf,
  ItemPhoto,
  MiniSheet,
  Money,
  readableOn,
  SectionHeading,
  Skeleton,
  Steps,
  ToneIcon,
} from '@/features/borrower-portal/components/mini/ui';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
const formatCurrency = (amount: number | null | undefined) => {
  if (amount === null || amount === undefined || isNaN(amount)) return '0.00 ETB';
  return (
    new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount) + ' ETB'
  );
};

interface DashboardClientProps {
  providers: LoanProvider[];
  initialLoanHistory: LoanDetails[];
  taxConfigs: Tax[];
  asOfDate: Date;
}

interface EligibilityState {
  limits: Record<string, number>;
  reasons: Record<string, string>;
}

interface AgreementState {
  terms?: TermsAndConditions;
  hasAgreed?: boolean;
}

export function DashboardClient({
  providers,
  initialLoanHistory,
  taxConfigs,
  asOfDate,
}: DashboardClientProps) {
  const t = useTranslations('borrowerPortal.dashboardClient');
  const router = useRouter();
  const searchParams = useSearchParams();
  const providerIdFromUrl = searchParams.get('providerId');
  const borrowerId = searchParams.get('borrowerId');
  const { toast } = useToast();

  const [loanHistory, setLoanHistory] = useState(initialLoanHistory);
  const [selectedProviderId, setSelectedProviderId] = useState(
    providerIdFromUrl ?? providers[0]?.id,
  );
  const [isRepayDialogOpen, setIsRepayDialogOpen] = useState(false);
  const [repayingLoanInfo, setRepayingLoanInfo] = useState<{
    loan: LoanDetails;
    balanceDue: number;
  } | null>(null);
  const [isRecalculating, setIsRecalculating] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityState>({
    limits: {},
    reasons: {},
  });
  // Customer info or statement figures are still being fetched: the limit will be redone.
  const [isUpdatingLimit, setIsUpdatingLimit] = useState(false);
  const calculationRef = useRef(0);
  const dataWatchRef = useRef<AbortController | null>(null);
  const selectedProviderIdRef = useRef(selectedProviderId);

  const [agreementState, setAgreementState] = useState<AgreementState>({});
  const [selectedAccount, setSelectedAccount] = useState<any | null>(null);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [isAgreementDialogOpen, setIsAgreementDialogOpen] = useState(false);
  const [productToApply, setProductToApply] = useState<LoanProduct | null>(null);
  const [agreementChecked, setAgreementChecked] = useState(false);

  const [isMaxLimitVisible, setIsMaxLimitVisible] = useState(true);
  const [isAvailableVisible, setIsAvailableVisible] = useState(true);

  const checkAgreement = useCallback(
    async (providerId: string) => {
      if (!borrowerId) return;

      try {
        const response = await bffFetch(
          `/api/borrowers/agreements?providerId=${providerId}&borrowerId=${borrowerId}`,
        );
        if (!response.ok) throw new Error(t('failedToCheckAgreement'));
        const data = await response.json();
        setAgreementState(data);
      } catch (error) {
        console.error(error);
        toast({
          title: t('error'),
          description: t('couldNotVerifyAgreement'),
          variant: 'destructive',
        });
      }
    },
    [borrowerId, toast, t],
  );

  const handleAcceptAgreement = async () => {
    if (!borrowerId || !agreementState.terms) return;
    try {
      const response = await bffFetch('/api/borrowers/agreements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ borrowerId, termsId: agreementState.terms.id }),
      });
      if (!response.ok) throw new Error(t('failedToAcceptAgreement'));

      setAgreementState((prev) => ({ ...prev, hasAgreed: true }));
      setIsAgreementDialogOpen(false);

      // Now proceed with the original action
      if (productToApply) {
        handleApply(productToApply);
      }
    } catch (error) {
      console.error(error);
      toast({
        title: t('error'),
        description: t('couldNotSaveAgreement'),
        variant: 'destructive',
      });
    }
  };

  const recalculateEligibility = useCallback(
    async (providerId: string) => {
      if (!borrowerId) return;

      // Only the newest calculation may show: an older one can finish later and would put back
      // a limit worked out before new data landed (or for the provider the user just left).
      const calculation = ++calculationRef.current;
      const isLatest = () => calculation === calculationRef.current;
      setIsRecalculating(true);
      const provider = providers.find((p) => p.id === providerId);
      if (!provider) {
        setIsRecalculating(false);
        return;
      }

      try {
        const newLimits: Record<string, number> = {};
        const newReasons: Record<string, string> = {};

        for (const product of provider.products) {
          const { isEligible, reason, maxLoanAmount } = await checkLoanEligibility(
            borrowerId,
            providerId,
            product.id,
          );
          newLimits[product.id] = isEligible ? maxLoanAmount : 0;
          newReasons[product.id] = reason;
        }

        if (!isLatest()) return;
        setEligibility({ limits: newLimits, reasons: newReasons });
      } catch (error) {
        if (!isLatest()) return;
        console.error('Error recalculating eligibility:', error);
        const defaultReason = t('couldNotCalculateEligibility');
        const newReasons = provider.products.reduce(
          (acc, p) => ({ ...acc, [p.id]: defaultReason }),
          {},
        );
        setEligibility({ limits: {}, reasons: newReasons });
        toast({
          title: t('calculationError'),
          description: defaultReason,
          variant: 'destructive',
        });
      } finally {
        if (isLatest()) setIsRecalculating(false);
      }
    },
    [borrowerId, providers, toast, t],
  );

  useEffect(() => {
    selectedProviderIdRef.current = selectedProviderId;
  }, [selectedProviderId]);

  useEffect(() => () => dataWatchRef.current?.abort(), []);

  // After /api/phone-accounts/fetch-customer: redo the limit when new data has been stored, and
  // while more is still being fetched (a new customer's statement can take minutes in a rush),
  // keep asking and redo it each time something lands - so the limit appears in this visit.
  const followDataFetch = useCallback(
    async (accountNumber: string, fetched: any) => {
      dataWatchRef.current?.abort();
      const recalculate = () => {
        const providerId = selectedProviderIdRef.current;
        if (providerId) recalculateEligibility(providerId);
      };
      if (fetched?.changed) recalculate();
      if (!fetched?.pending) return;

      const controller = new AbortController();
      dataWatchRef.current = controller;
      let stamp = `${fetched.customerInfoFetchedAt}|${fetched.figuresComputedAt}`;
      setIsUpdatingLimit(true);
      try {
        const giveUpAt = Date.now() + 15 * 60 * 1000;
        while (Date.now() < giveUpAt) {
          const askedAt = Date.now();
          // Waits up to 20 s on the server for the data to land.
          const res = await bffFetch(
            `/api/phone-accounts/data-status?accountNumber=${encodeURIComponent(accountNumber)}`,
            { signal: controller.signal },
          );
          if (!res.ok) break;
          const status = await res.json();
          const next = `${status.customerInfoFetchedAt}|${status.figuresComputedAt}`;
          if (next !== stamp) {
            stamp = next;
            recalculate();
          }
          if (!status.busy) break;
          if (Date.now() - askedAt < 2000) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
          }
        }
      } catch {
        // Stopped (left the page, or another account was chosen) or offline: the limit is
        // worked out again on the next visit.
      } finally {
        if (dataWatchRef.current === controller) {
          dataWatchRef.current = null;
          setIsUpdatingLimit(false);
        }
      }
    },
    [recalculateEligibility],
  );

  useEffect(() => {
    setLoanHistory(initialLoanHistory);
  }, [initialLoanHistory]);

  useEffect(() => {
    // When the super-app provides a borrowerId (phone), check for an active associated account.
    // If none exists, open a blocking modal to force the user to select one.
    const checkActive = async () => {
      if (!borrowerId) return;
      try {
        const res = await bffFetch(
          `/api/phone-accounts?phoneNumber=${encodeURIComponent(borrowerId)}`,
        );
        if (!res.ok) {
          setShowAccountModal(true);
          return;
        }
        const items = await res.json();
        const active = items && items.find((i: any) => i.isActive);
        if (active) {
          setSelectedAccount(active);
          // Ensure customer info is provisioned for this active account
          try {
            const providerIdToUse = providerIdFromUrl || providers[0]?.id;
            bffFetch('/api/phone-accounts/fetch-customer', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                phoneNumber: borrowerId,
                accountNumber: active.accountNumber,
                providerId: providerIdToUse,
              }),
            })
              .then((res) => (res.ok ? res.json() : null))
              .then((data) => {
                // The limit on screen was worked out before this data landed.
                if (data) followDataFetch(active.accountNumber, data);
              })
              .catch(() => {
                /* ignore */
              });
          } catch (e) {
            // ignore
          }
        } else {
          setShowAccountModal(true);
        }
      } catch (err) {
        setShowAccountModal(true);
      }
    };

    checkActive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [borrowerId, providerIdFromUrl, providers]);

  useEffect(() => {
    if (providers.length > 0 && borrowerId) {
      const providerIdToUse = providerIdFromUrl || providers[0]?.id;
      if (providerIdToUse) {
        setSelectedProviderId(providerIdToUse);
        if (Object.keys(eligibility.limits).length === 0) {
          // Only run on initial load
          recalculateEligibility(providerIdToUse);
        }
        checkAgreement(providerIdToUse);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providers, borrowerId, providerIdFromUrl]);

  const { overallMaxLimit, totalBorrowed, availableToBorrow } = useMemo(() => {
    const unpaidLoans = loanHistory.filter((loan) => loan.repaymentStatus === 'Unpaid');
    const outstandingPrincipal = unpaidLoans.reduce(
      (acc, loan) => acc + (loan.loanAmount - (loan.repaidAmount || 0)),
      0,
    );

    const maxLimitFromTiers = Object.values(eligibility.limits).reduce(
      (max, limit) => Math.max(max, limit),
      0,
    );

    // Correct logic as per user's request
    const availableToBorrow = maxLimitFromTiers - outstandingPrincipal;

    return {
      overallMaxLimit: maxLimitFromTiers,
      totalBorrowed: outstandingPrincipal,
      availableToBorrow: Math.max(0, availableToBorrow),
    };
  }, [eligibility.limits, loanHistory]);

  const activeLoansByProduct = useMemo(() => {
    const unpaidLoans = loanHistory.filter((loan) => loan.repaymentStatus === 'Unpaid');
    return unpaidLoans.reduce(
      (acc, loan) => {
        // Use the active installment due date when present, otherwise fall back to loan.dueDate
        const activeInst = Array.isArray((loan as any).installments)
          ? (loan as any).installments.find((i: any) => i.isActive)
          : undefined;
        const effectiveDue = activeInst ? new Date(activeInst.dueDate) : new Date(loan.dueDate);
        const existing = acc[loan.product.id];
        const existingEffectiveDue = existing
          ? Array.isArray(existing.installments)
            ? existing.installments.find((i: any) => i.isActive)?.dueDate
              ? new Date(existing.installments.find((i: any) => i.isActive)!.dueDate)
              : new Date(existing.dueDate)
            : new Date(existing.dueDate)
          : null;
        if (!acc[loan.product.id] || effectiveDue > (existingEffectiveDue || new Date(0))) {
          acc[loan.product.id] = loan;
        }
        return acc;
      },
      {} as Record<string, LoanDetails>,
    );
  }, [loanHistory]);

  const selectedProvider = useMemo(() => {
    return providers.find((p) => p.id === selectedProviderId) || providers[0] || null;
  }, [selectedProviderId, providers]);

  const handleApply = async (product: LoanProduct) => {
    if (agreementState.terms && !agreementState.hasAgreed) {
      setProductToApply(product);
      setIsAgreementDialogOpen(true);
      return;
    }

    const params = new URLSearchParams(searchParams.toString());
    params.set('providerId', selectedProviderId!);
    params.set('product', product.id);
    // Remove the shop flow's "step" param so /apply defaults to "calculator"
    params.delete('step');

    // Fetch fresh eligibility for this borrower + provider to ensure UI uses up-to-date limit
    let productLimit = eligibility.limits[product.id] ?? 0;
    try {
      if (borrowerId && selectedProviderId) {
        const res = await bffFetch(
          `/api/eligibility?providerId=${encodeURIComponent(selectedProviderId)}`,
        );
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.limits)) {
            const found = data.limits.find((l: any) => l.productId === product.id);
            if (found && typeof found.limit === 'number') {
              productLimit = found.limit;
            }
          }
        }
      }
    } catch (e) {
      // ignore network errors and fall back to existing limit
      console.error('Failed to fetch fresh eligibility:', e);
    }

    params.set('min', String(product.minLoan ?? 0));
    params.set('max', String(productLimit));
    router.push(`/apply?${params.toString()}`);
  };

  const handleProviderSelect = (providerId: string) => {
    setSelectedProviderId(providerId);
    const params = new URLSearchParams(searchParams.toString());
    params.set('providerId', providerId);
    router.push(`/loan?${params.toString()}`, { scroll: false });
    recalculateEligibility(providerId);
    checkAgreement(providerId);
  };

  const handleRepay = (loan: LoanDetails, balanceDue: number) => {
    setRepayingLoanInfo({ loan, balanceDue });
    setIsRepayDialogOpen(true);
  };

  const handleConfirmRepayment = async (amount: number) => {
    if (!repayingLoanInfo) return;
    try {
      const response = await bffFetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loanId: repayingLoanInfo.loan.id, amount }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || t('failedToProcessPayment'));
      }

      const updatedLoanData = await response.json();

      const finalLoanObject: LoanDetails = {
        ...updatedLoanData,
        providerName: repayingLoanInfo.loan.providerName,
        productName: repayingLoanInfo.loan.productName,
        product: repayingLoanInfo.loan.product,
        provider: repayingLoanInfo.loan.provider,
        disbursedDate: new Date(updatedLoanData.disbursedDate),
        dueDate: new Date(updatedLoanData.dueDate),
        payments: updatedLoanData.payments,
      };

      setLoanHistory((prevHistory) =>
        prevHistory.map((l) => (l.id === updatedLoanData.id ? finalLoanObject : l)),
      );

      // Re-check eligibility after repayment
      if (selectedProviderId) {
        recalculateEligibility(selectedProviderId);
      }

      toast({
        title: t('paymentSuccessful'),
        description: t('hasBeenPaidTowards', { amount: formatCurrency(amount) }),
      });

      try {
        if (typeof window !== 'undefined') {
          const event = new CustomEvent('payment:completed', {
            detail: { loanId: updatedLoanData.id },
          });
          window.dispatchEvent(event);
          try {
            const bc = new BroadcastChannel('payments');
            bc.postMessage({ loanId: updatedLoanData.id });
            bc.close();
          } catch (e) {
            // BroadcastChannel may not be available in some environments, ignore
          }
        }
      } catch (e) {
        // ignore
      }
    } catch (error: any) {
      toast({
        title: t('paymentError'),
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setIsRepayDialogOpen(false);
      setRepayingLoanInfo(null);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onCustom = () => {
      router.refresh();
    };

    window.addEventListener('payment:completed', onCustom as EventListener);
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel('payments');
      bc.addEventListener('message', onCustom as EventListener);
    } catch (e) {
      // ignore if BroadcastChannel not supported
    }

    return () => {
      window.removeEventListener('payment:completed', onCustom as EventListener);
      try {
        bc?.close();
      } catch (e) {
        // ignore
      }
    };
  }, [router]);

  const renderAmount = (amount: number, isVisible: boolean) => {
    if (!isVisible) {
      return '••••••';
    }
    return formatCurrency(amount);
  };

  // step=products: choosing a loan plan for an item in the shop (step 2 of 3).
  const checkout = searchParams.get('step') === 'products';
  const itemId = searchParams.get('itemId');
  const checkoutAmount = Number(searchParams.get('amount')) || 0;
  const checkoutQty = Number(searchParams.get('qty')) || 1;
  const [checkoutItem, setCheckoutItem] = useState<any>(null);

  useEffect(() => {
    if (!checkout || !itemId) return;
    bffFetch(`/api/shop/${encodeURIComponent(itemId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((item) => item && setCheckoutItem(item))
      .catch(() => {});
  }, [checkout, itemId]);

  const color = selectedProvider?.colorHex || '#fdb913';
  const onColor = readableOn(color);
  const activeProducts = selectedProvider?.products.filter((p) => p.status === 'Active') ?? [];
  const backToItem = miniHref('/loan', borrowerId ?? '', {
    itemId,
    qty: searchParams.get('qty'),
    optionValueIds: searchParams.get('optionValueIds'),
  });

  return (
    <>
      <div className="flex min-h-dvh flex-col">
        {checkout ? (
          <MiniHeader back={backToItem} title={t('chooseALoanPlan')} subtitle={t('step2Of3')} />
        ) : (
          <MiniHeader brand right={<EarnLink borrowerId={borrowerId ?? ''} />} />
        )}

        <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 px-4 pb-6 pt-4">
          {checkout && (
            <div className="mini-rise space-y-4">
              <Steps steps={[t('stepItem'), t('stepLoanPlan'), t('stepConfirm')]} current={1} />
              <div className={cn(card, 'flex items-center gap-3 p-3')}>
                <ItemPhoto
                  src={firstImage(checkoutItem?.imageUrl)}
                  alt=""
                  className="h-14 w-14 shrink-0 rounded-2xl bg-white ring-1 ring-stone-200"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-stone-500">{t('youReBuying')}</p>
                  {checkoutItem ? (
                    <p className="truncate text-[15px] font-semibold text-stone-900">
                      {checkoutQty > 1 ? `${checkoutQty} × ` : ''}
                      {checkoutItem.name}
                    </p>
                  ) : (
                    <Skeleton className="mt-1 h-4 w-32" />
                  )}
                </div>
                <Money
                  amount={checkoutAmount}
                  className="shrink-0 text-[15px] font-bold text-stone-900"
                />
              </div>
            </div>
          )}

          {providers.length > 1 && (
            <div
              className="mini-no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4"
              role="tablist"
              aria-label={t('lenders')}
            >
              {providers.map((provider) => {
                const active = selectedProviderId === provider.id;
                return (
                  <button
                    key={provider.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleProviderSelect(provider.id)}
                    className="mini-pressable flex h-12 shrink-0 items-center gap-2 rounded-full bg-white pl-1.5 pr-4 ring-1 ring-inset ring-stone-200"
                    style={
                      active
                        ? { boxShadow: `inset 0 0 0 2px ${provider.colorHex || '#fdb913'}` }
                        : undefined
                    }
                  >
                    <span
                      className="flex h-9 w-9 items-center justify-center rounded-full"
                      style={{
                        backgroundColor: `${provider.colorHex || '#fdb913'}22`,
                        color: inkOf(provider.colorHex),
                      }}
                    >
                      {isRecalculating && active ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <IconDisplay iconName={provider.icon} className="h-4 w-4" />
                      )}
                    </span>
                    <span
                      className={cn(
                        'text-sm font-semibold',
                        active ? 'text-stone-900' : 'text-stone-600',
                      )}
                    >
                      {provider.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {selectedAccount ? (
            <div
              className="relative overflow-hidden rounded-3xl p-4 shadow-sm"
              style={{ backgroundColor: color, color: onColor }}
            >
              <div className="pointer-events-none absolute inset-0 opacity-[0.12]" aria-hidden>
                <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
                  <defs>
                    <pattern
                      id="hex-pattern"
                      patternUnits="userSpaceOnUse"
                      width="40"
                      height="69.28"
                    >
                      <polygon
                        points="20,0 40,17.32 40,51.96 20,69.28 0,51.96 0,17.32"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        fill="none"
                      />
                    </pattern>
                  </defs>
                  <rect width="100%" height="100%" fill="url(#hex-pattern)" />
                </svg>
              </div>
              <div className="relative flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium opacity-75">
                    {selectedProvider?.name ?? t('yourAccount')}
                  </p>
                  <p className="truncate text-[15px] font-semibold">
                    {selectedAccount.customerName}
                  </p>
                  <p className="font-mono text-sm tracking-wide opacity-90">
                    {selectedAccount.accountNumber}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAccountModal(true)}
                  className="mini-pressable shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold"
                  style={{
                    backgroundColor:
                      onColor === '#ffffff' ? 'rgba(255,255,255,0.2)' : 'rgba(28,25,23,0.1)',
                  }}
                >
                  {t('changeAccount')}
                </button>
              </div>
              <div
                className="relative mt-4 grid grid-cols-2 gap-3 border-t pt-3"
                style={{
                  borderColor:
                    onColor === '#ffffff' ? 'rgba(255,255,255,0.25)' : 'rgba(28,25,23,0.12)',
                }}
              >
                <LimitFigure
                  label={t('maxLimit')}
                  value={renderAmount(overallMaxLimit, isMaxLimitVisible)}
                  visible={isMaxLimitVisible}
                  onToggle={() => setIsMaxLimitVisible((v) => !v)}
                  loading={isRecalculating}
                  skeletonTone={onColor}
                />
                <LimitFigure
                  label={t('available')}
                  value={renderAmount(availableToBorrow, isAvailableVisible)}
                  visible={isAvailableVisible}
                  onToggle={() => setIsAvailableVisible((v) => !v)}
                  loading={isRecalculating}
                  skeletonTone={onColor}
                  alignEnd
                />
              </div>
              {isUpdatingLimit && (
                <p className="relative mt-3 flex items-center gap-2 text-xs opacity-80">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {t('checkingYourAccountActivity')}
                </p>
              )}
            </div>
          ) : (
            <Skeleton className="h-40 rounded-3xl" />
          )}

          {!checkout && (
            <Link
              href={tabHref.loans(borrowerId ?? '')}
              className={cn(card, 'mini-pressable flex items-center gap-3 p-4')}
            >
              <ToneIcon tone="neutral">
                <History className="h-[18px] w-[18px]" />
              </ToneIcon>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-stone-900">
                  {t('loanHistory')}
                </span>
                <span className="block text-[13px] text-stone-500">
                  {t('yourLoansRepaymentsAnd')}
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-stone-400" />
            </Link>
          )}

          {selectedProvider && (
            <section>
              <SectionHeading
                title={checkout ? t('plansFrom', { name: selectedProvider.name }) : t('loanPlans')}
                subtitle={
                  checkout ? t('youSeeTheFull') : t('from', { name: selectedProvider.name })
                }
              />
              <div className="space-y-3">
                {activeProducts.map((product) => {
                  const productLimit = eligibility.limits[product.id] ?? 0;
                  const isEligible = productLimit > 0;
                  const reason = eligibility.reasons[product.id] || '';

                  return (
                    <ProductCard
                      key={product.id}
                      product={{
                        ...product,
                        availableLimit: productLimit,
                      }}
                      taxConfigs={taxConfigs}
                      providerColor={selectedProvider.colorHex}
                      activeLoan={activeLoansByProduct[product.id]}
                      onApply={() => handleApply(product)}
                      onRepay={handleRepay}
                      IconDisplayComponent={IconDisplay}
                      isEligible={isEligible}
                      eligibilityReason={reason}
                      availableToBorrow={availableToBorrow}
                      asOfDate={asOfDate}
                      checking={isRecalculating}
                      actionLabel={checkout ? t('choose') : t('apply')}
                      orderAmount={checkout ? checkoutAmount : undefined}
                      providerCanFund={
                        !checkout ||
                        typeof selectedProvider.initialBalance !== 'number' ||
                        selectedProvider.initialBalance >= checkoutAmount
                      }
                    />
                  );
                })}
              </div>
              {activeProducts.length === 0 && (
                <EmptyState
                  tone="neutral"
                  icon={<Landmark className="h-8 w-8" />}
                  title={t('noLoanPlansRight')}
                  text={t('hasNoLoanPlans', { name: selectedProvider.name })}
                />
              )}
            </section>
          )}
        </main>

        {!checkout && <MiniTabBar active="loans" borrowerId={borrowerId ?? ''} />}
      </div>

      {repayingLoanInfo && (
        <RepaymentDialog
          isOpen={isRepayDialogOpen}
          onClose={() => setIsRepayDialogOpen(false)}
          onConfirm={handleConfirmRepayment}
          loan={repayingLoanInfo.loan}
          totalBalanceDue={repayingLoanInfo.balanceDue}
          providerColor={selectedProvider?.colorHex}
          taxConfigs={taxConfigs}
          asOfDate={asOfDate}
        />
      )}

      <MiniSheet
        open={isAgreementDialogOpen}
        onOpenChange={setIsAgreementDialogOpen}
        title={t('termsAndConditions')}
        description={t('acceptTermsOf', { lender: selectedProvider?.name ?? t('theLender') })}
        footer={
          <div className="space-y-3">
            <label htmlFor="terms" className="flex items-start gap-3 text-sm text-stone-800">
              <Checkbox
                id="terms"
                checked={agreementChecked}
                onCheckedChange={(checked) => setAgreementChecked(!!checked)}
                className="mt-0.5"
              />
              {t('iHaveReadAnd')}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className={btn.outline}
                onClick={() => setIsAgreementDialogOpen(false)}
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={handleAcceptAgreement}
                disabled={!agreementChecked}
                className={btn.primary}
                style={agreementChecked ? { backgroundColor: color, color: onColor } : undefined}
              >
                {t('iAgree')}
              </button>
            </div>
          </div>
        }
      >
        <div className="whitespace-pre-wrap rounded-2xl bg-stone-50 p-4 text-sm leading-relaxed text-stone-700">
          {agreementState.terms?.content}
        </div>
      </MiniSheet>

      <MiniSheet
        open={showAccountModal}
        onOpenChange={(open) => {
          if (!open && !selectedAccount) return;
          setShowAccountModal(open);
        }}
        required={!selectedAccount}
        title={t('chooseYourAccount')}
        description={t('yourLoanIsPaid')}
      >
        {borrowerId && (
          <AccountSelector
            phoneNumber={borrowerId}
            onSelected={(acc) => {
              (async () => {
                setSelectedAccount(acc);
                try {
                  const providerIdToUse =
                    selectedProviderId || providerIdFromUrl || providers[0]?.id;
                  const res = await bffFetch('/api/phone-accounts/fetch-customer', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      phoneNumber: borrowerId,
                      accountNumber: acc.accountNumber,
                      providerId: providerIdToUse,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    toast({
                      title: t('provisioningFailed'),
                      description: data?.error || JSON.stringify(data),
                      variant: 'destructive',
                    });
                  } else {
                    toast(
                      data?.pending && !data?.saved && !data?.reused
                        ? {
                            title: t('fetchingYourDetails'),
                            description: t('yourLimitWillUpdate'),
                          }
                        : {
                            title: t('accountSaved'),
                            description: t('yourLimitIsBeing'),
                          },
                    );
                    followDataFetch(acc.accountNumber, data);
                  }
                } catch (err: any) {
                  toast({
                    title: t('provisioningError'),
                    description: String(err?.message ?? err),
                    variant: 'destructive',
                  });
                }
                setShowAccountModal(false);
              })();
            }}
          />
        )}
      </MiniSheet>
    </>
  );
}

/** One of the account card's two figures, with its show/hide eye. */
function LimitFigure({
  label,
  value,
  visible,
  onToggle,
  loading,
  skeletonTone,
  alignEnd,
}: {
  label: string;
  value: string;
  visible: boolean;
  onToggle: () => void;
  loading: boolean;
  skeletonTone: string;
  alignEnd?: boolean;
}) {
  const t = useTranslations('borrowerPortal.dashboardClient');
  return (
    <div className={cn('min-w-0', alignEnd && 'text-right')}>
      <div className={cn('flex items-center gap-1.5', alignEnd && 'justify-end')}>
        <p className="text-xs font-medium opacity-75">{label}</p>
        <button
          type="button"
          onClick={onToggle}
          aria-label={
            visible
              ? t('hide', { label: label.toLowerCase() })
              : t('show', { label: label.toLowerCase() })
          }
          className="flex h-6 w-6 items-center justify-center rounded-full opacity-75 hover:opacity-100"
        >
          {visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </button>
      </div>
      {loading ? (
        <div
          className={cn('mt-1 h-7 w-28 animate-pulse rounded-lg', alignEnd && 'ml-auto')}
          style={{
            backgroundColor:
              skeletonTone === '#ffffff' ? 'rgba(255,255,255,0.25)' : 'rgba(28,25,23,0.12)',
          }}
          aria-hidden
        />
      ) : (
        <p className="truncate text-xl font-extrabold tracking-tight tabular-nums">{value}</p>
      )}
    </div>
  );
}
