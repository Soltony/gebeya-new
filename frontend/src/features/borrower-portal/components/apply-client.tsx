'use client';

/* Moved from gebeya/src/app/apply/client.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import { useState, useEffect, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { LoanProvider, LoanDetails, Tax } from '@/shared/gebeya/lib/types';
import { Landmark, Loader2, SearchX } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { LoanOfferAndCalculator } from '@/features/borrower-portal/components/loan/loan-offer-and-calculator';
import { LoanDetailsView } from '@/features/borrower-portal/components/loan/loan-details-view';
import { useToast } from '@/shared/gebeya/hooks/use-toast';
import AccountSelector from '@/features/borrower-portal/components/loan/account-selector';
import { MiniHeader } from '@/features/borrower-portal/components/mini/mini-shell';
import {
  btn,
  card,
  EmptyState,
  MiniSheet,
  Steps,
  ToneIcon,
} from '@/features/borrower-portal/components/mini/ui';

import { bffFetch } from '@/infrastructure/api/bff-fetch';
import {
  CheckoutExtras,
  useCheckoutExtras,
} from '@/features/referral-points/components/checkout/checkout-extras';
import { formatEtb } from '@/shared/gebeya/lib/order-status';
type Step = 'calculator' | 'details';

export function ApplyClient({
  provider,
  taxConfigs,
}: {
  provider: LoanProvider;
  taxConfigs: Tax[] | null;
}) {
  const t = useTranslations('borrowerPortal.applyClient');
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const productId = searchParams.get('product');
  const borrowerId = searchParams.get('borrowerId');

  const selectedProduct = useMemo(() => {
    if (!provider || !productId) return null;
    return provider.products.find((p) => p.id === productId) || null;
  }, [provider, productId]);

  const initialStep: Step = (searchParams.get('step') as Step) || 'calculator';

  const [step, setStep] = useState<Step>(initialStep);
  const [loanDetails, setLoanDetails] = useState<LoanDetails | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<any | null>(null);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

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
            bffFetch('/api/phone-accounts/fetch-customer', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                phoneNumber: borrowerId,
                accountNumber: active.accountNumber,
                providerId: provider?.id,
              }),
            })
              .then(() => {
                /* fire-and-forget */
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
  }, [borrowerId]);

  // Pay later: a referral code and loyalty points come before the loan plan's
  // figures, since the loan finances what is left after the points.
  const isBnplCheckout = Boolean(searchParams.get('itemId'));
  const checkoutLines = isBnplCheckout
    ? [
        {
          itemId: searchParams.get('itemId') ?? '',
          quantity: parseInt(searchParams.get('qty') || '1', 10) || 1,
          optionSelections: (searchParams.get('optionValueIds') || '')
            .split(',')
            .filter(Boolean)
            .map((optionValueId) => ({ optionValueId })),
        },
      ]
    : [];
  const extras = useCheckoutExtras({
    items: checkoutLines,
    paymentType: 'BNPL',
    productId: selectedProduct?.id,
    enabled: isBnplCheckout && !!selectedProduct && step === 'calculator',
  });
  const pointsChosen = extras.usePoints && extras.points > 0;
  const urlAmount = searchParams.get('amount')
    ? parseFloat(searchParams.get('amount')!)
    : undefined;
  const financed = pointsChosen && extras.total !== null ? extras.total : urlAmount;

  const eligibilityResult = useMemo(() => {
    const min = searchParams.get('min');
    const max = searchParams.get('max');

    return {
      isEligible: true,
      suggestedLoanAmountMin: min ? parseFloat(min) : (selectedProduct?.minLoan ?? 0),
      suggestedLoanAmountMax: max ? parseFloat(max) : (selectedProduct?.maxLoan ?? 0),
      reason: t('youAreEligibleFor'),
    };
  }, [searchParams, selectedProduct, t]);

  const handleLoanAccept = async (
    details: Omit<LoanDetails, 'id' | 'providerName' | 'productName' | 'payments'>,
  ) => {
    if (!selectedProduct || !borrowerId) {
      toast({
        title: t('error'),
        description: t('missingRequiredInformation'),
        variant: 'destructive',
      });
      return;
    }

    // Prevent double-submission
    if (isSubmitting) {
      return;
    }
    if (pointsChosen && !extras.ready) {
      toast({
        title: t('oneMoment'),
        description: t('weAreWorkingOut'),
      });
      return;
    }

    setIsSubmitting(true);

    try {
      const itemId = searchParams.get('itemId');
      const isBnplOrder = !!itemId;

      if (isBnplOrder) {
        // ── BNPL Flow: NO loan creation here. Just create the order. ──
        // The loan will be created when borrower confirms delivery.
        const qty = parseInt(searchParams.get('qty') || '1', 10) || 1;
        const optionValueIds = searchParams.get('optionValueIds');
        const optionSelections = optionValueIds
          ? optionValueIds.split(',').map((vid) => ({ optionValueId: vid }))
          : [];

        // Fetch item to get merchantId
        const itemRes = await bffFetch(`/api/shop/${itemId}`);
        if (!itemRes.ok) throw new Error(t('failedToFetchItem'));
        const itemData = await itemRes.json();

        const orderRes = await bffFetch('/api/bnpl/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            borrowerId,
            merchantId: itemData.merchantId || itemData.merchant?.id,
            productId: selectedProduct.id,
            loanAmount: details.loanAmount,
            creditAccount: selectedAccount?.accountNumber || '',
            items: [{ itemId, quantity: qty, optionSelections }],
            ...extras.orderFields(),
          }),
        });

        if (!orderRes.ok) {
          const err = await orderRes.json().catch(() => ({}));
          throw new Error(err.error || t('failedToPlaceOrder'));
        }

        // Build display-only details (no real loan exists yet)
        const displayLoan: LoanDetails = {
          id: 'pending-bnpl',
          borrowerId,
          loanAmount: details.loanAmount,
          serviceFee: details.serviceFee || 0,
          disbursedDate: new Date(details.disbursedDate),
          dueDate: new Date(details.dueDate),
          repaymentStatus: 'Unpaid',
          payments: [],
          productName: selectedProduct.name,
          providerName: provider.name,
          repaidAmount: 0,
          penaltyAmount: 0,
          product: selectedProduct,
        };
        setLoanDetails(displayLoan);
        setStep('details');
        toast({
          title: t('orderPlaced'),
          description: t('yourOrderHasBeen'),
        });
      } else {
        // ── Regular Loan Flow: Create loan and disburse immediately ──
        const finalDetails = {
          borrowerId,
          productId: selectedProduct.id,
          loanAmount: details.loanAmount,
          disbursedDate: details.disbursedDate,
          dueDate: details.dueDate,
          creditAccount: selectedAccount?.accountNumber || undefined,
        };

        const response = await bffFetch('/api/loans', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(finalDetails),
        });

        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.error || t('failedToSaveThe'));
        }

        const savedLoan = await response.json();

        const displayLoan: LoanDetails = {
          ...savedLoan,
          providerName: provider.name,
          productName: selectedProduct.name,
          disbursedDate: new Date(savedLoan.disbursedDate),
          dueDate: new Date(savedLoan.dueDate),
          payments: [],
        };
        setLoanDetails(displayLoan);
        setStep('details');
        toast({ title: t('success'), description: t('yourLoanHasBeen') });

        // Disburse immediately
        try {
          if (selectedAccount && selectedAccount.accountNumber) {
            const disRes = await bffFetch('/api/external/disbursement', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                creditAccount: selectedAccount.accountNumber,
                providerId: provider.id,
                amount: savedLoan.netDisbursedAmount ?? savedLoan.loanAmount,
                loanId: savedLoan.id,
              }),
            });

            if (!disRes.ok) {
              const err = await disRes.json().catch(() => null);
              toast({
                title: t('disbursementFailed'),
                description: err?.error || JSON.stringify(err) || t('upstreamDisbursementFailed'),
                variant: 'destructive',
              });
            } else {
              toast({
                title: t('disbursementSent'),
                description: t('externalDisbursementRequestWas'),
              });
            }
          } else {
            toast({
              title: t('noAccountSelected'),
              description: t('noDisbursementAccountWas'),
              variant: 'warning',
            });
          }
        } catch (err: any) {
          toast({
            title: t('disbursementError'),
            description: String(err?.message ?? err),
            variant: 'destructive',
          });
        }
      }
    } catch (error: any) {
      toast({
        title: t('error'),
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBack = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('product');
    params.delete('step');
    router.push(`/loan?${params.toString()}`);
  };

  const handleReset = () => {
    const bp = searchParams.get('borrowerId') || '';
    const itemId = searchParams.get('itemId');
    if (itemId) {
      // BNPL: go to orders page
      router.push(`/bnpl/orders?borrowerId=${encodeURIComponent(bp)}`);
    } else {
      // Regular loan: go back to dashboard
      router.push(`/loan?borrowerId=${encodeURIComponent(bp)}`);
    }
  };

  const isBnpl = Boolean(searchParams.get('itemId'));
  // Back to the loan plans (the shop's step 2, or the dashboard).
  const backParams = new URLSearchParams(searchParams.toString());
  backParams.delete('product');
  backParams.delete('min');
  backParams.delete('max');
  if (isBnpl) backParams.set('step', 'products');
  else backParams.delete('step');
  const backHref = `/loan?${backParams.toString()}`;

  const renderStep = () => {
    switch (step) {
      case 'calculator':
        if (selectedProduct) {
          return (
            <>
              {isBnpl ? (
                <>
                  <CheckoutExtras extras={extras} paymentType="BNPL" />
                  {pointsChosen && extras.quote && extras.quote.pointsDiscount > 0 ? (
                    <p className="px-1 text-[13px] text-stone-600">
                      {t('loyaltyPointsTheLoan', {
                        totalBeforePoints: formatEtb(extras.quote.totalBeforePoints),
                        pointsDiscount: formatEtb(extras.quote.pointsDiscount),
                      })}{' '}
                      <strong className="text-stone-900">
                        {formatEtb(extras.quote.totalAmount)}
                      </strong>
                      .
                    </p>
                  ) : null}
                </>
              ) : null}
              <LoanOfferAndCalculator
                product={selectedProduct}
                taxConfigs={taxConfigs || []}
                isLoading={false}
                eligibilityResult={eligibilityResult}
                onAccept={handleLoanAccept}
                providerColor={provider.colorHex}
                isSubmitting={isSubmitting}
                isBnplOrder={isBnpl}
                bnplAmount={financed}
                onChangePlan={() => router.push(backHref)}
              />
            </>
          );
        }
        if (productId && !selectedProduct) {
          return (
            <EmptyState
              tone="neutral"
              icon={<SearchX className="h-8 w-8" />}
              title={t('thisLoanPlanIsn')}
              text={t('itMayHaveBeen')}
              action={
                <button
                  type="button"
                  onClick={() => router.push(backHref)}
                  className={cn(btn.primary, 'w-full')}
                >
                  {t('seeLoanPlans')}
                </button>
              }
            />
          );
        }
        return (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-stone-400" />
          </div>
        );

      case 'details':
        if (loanDetails && selectedProduct) {
          return (
            <LoanDetailsView
              details={loanDetails}
              product={selectedProduct}
              onReset={handleReset}
              providerColor={provider.colorHex}
              isBnplOrder={isBnpl}
            />
          );
        }
        return (
          <div className="flex h-48 items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-stone-400" />
          </div>
        );
      default:
        return <div className="text-center">{t('invalidStep')}</div>;
    }
  };

  return (
    <div className="flex min-h-dvh flex-col">
      {step === 'details' ? (
        <MiniHeader title={isBnpl ? t('orderPlaced2') : t('loanApproved')} />
      ) : (
        <MiniHeader
          back={backHref}
          title={isBnpl ? t('confirmYourLoan') : (selectedProduct?.name ?? t('yourLoan'))}
          subtitle={isBnpl ? t('step3Of3') : provider.name}
        />
      )}

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 pb-6 pt-4">
        {isBnpl && step === 'calculator' && (
          <Steps steps={[t('stepItem'), t('stepLoanPlan'), t('stepConfirm')]} current={2} />
        )}

        {selectedAccount && step === 'calculator' ? (
          <div className={cn(card, 'flex items-center gap-3 p-3.5')}>
            <ToneIcon tone="green">
              <Landmark className="h-[18px] w-[18px]" />
            </ToneIcon>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-stone-500">{t('yourNibAccount')}</p>
              <p className="truncate text-[15px] font-semibold text-stone-900">
                {selectedAccount.customerName}
              </p>
              <p className="font-mono text-xs tracking-wide text-stone-500">
                {selectedAccount.accountNumber}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAccountModal(true)}
              className="shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold text-shop-deeper hover:bg-shop-soft"
            >
              {t('change')}
            </button>
          </div>
        ) : null}

        {renderStep()}
      </main>

      {/* Required while there is no active account: it stays open until one is chosen. */}
      <MiniSheet
        open={showAccountModal}
        onOpenChange={(open) => {
          // prevent closing unless an account is selected
          if (!open && !selectedAccount) return;
          setShowAccountModal(open);
        }}
        required={!selectedAccount}
        title={t('chooseYourAccount')}
        description={t('theAccountForThis')}
      >
        {borrowerId && (
          <AccountSelector
            phoneNumber={borrowerId}
            onSelected={(acc) => {
              (async () => {
                setSelectedAccount(acc);
                try {
                  const res = await bffFetch('/api/phone-accounts/fetch-customer', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      phoneNumber: borrowerId,
                      accountNumber: acc.accountNumber,
                      providerId: provider?.id,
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
                    // pending without a result: the details are still being
                    // fetched in the background.
                    toast(
                      data?.pending && !data?.saved && !data?.reused
                        ? {
                            title: t('fetchingYourDetails'),
                            description: t('theyWillBeReady'),
                          }
                        : {
                            title: t('accountSaved'),
                            description: t('yourDetailsWereSaved'),
                          },
                    );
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
    </div>
  );
}
