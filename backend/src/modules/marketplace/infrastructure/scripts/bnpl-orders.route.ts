/* Moved from gebeya/src/app/api/bnpl/orders/route.ts (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import {
  calculateTotalRepayable,
  calculateInclusiveTax,
} from '#modules/loans/domain/loan-calculator.js';
import { addDays } from 'date-fns';
import { OrderPricingError } from '#modules/marketplace/infrastructure/scripts/order-pricing.script.js';
import { withDeadlockRetry } from '#core/infrastructure/prisma/deadlock-retry.js';
import { orderTransaction } from '#modules/marketplace/infrastructure/order-transaction.js';
import {
  orderPricingScript,
  withPointsDiscount,
} from '#modules/marketplace/infrastructure/scripts/order-pricing.script.js';
import { loyaltyPointsScript } from '#modules/marketplace/infrastructure/scripts/loyalty-points.script.js';
import { pointsDeliveryScript } from '#modules/marketplace/infrastructure/scripts/points-delivery.script.js';
import {
  OutOfStockError,
  stockScript,
} from '#modules/marketplace/infrastructure/scripts/stock.script.js';
import { borrowerValidationScript } from '#modules/loans/infrastructure/scripts/borrower-validation.script.js';
import { MiniAppAuthError } from '#modules/gebeya-core/infrastructure/script-session.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  CheckoutReferralRefused,
  NO_CHECKOUT_REFERRALS,
  type CheckoutReferrals,
} from '#modules/marketplace/application/checkout-referrals.port.js';
import {
  CheckoutPointsRefused,
  NO_CHECKOUT_POINTS,
  type CheckoutPoints,
} from '#modules/marketplace/application/checkout-points.port.js';

/** Optional checkout steps provided by other modules. */
export interface BnplOrdersExtensions {
  /** A referral code on the order (modules/referrals). Without it every code is refused. */
  referrals?: CheckoutReferrals;
  /** Loyalty points as a discount (modules/points). Without it points are refused. */
  points?: CheckoutPoints;
}

/** An app-made id per checkout, kept for retries (required with points). */
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** What a placed order is answered with. */
const PLACED_ORDER_INCLUDE = {
  merchant: true,
  orderItems: {
    include: {
      item: true,
      variant: true,
      optionSelections: { include: { optionValue: true } },
      discounts: true,
    },
  },
} as const;

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002';

/** What the customer is told when the plan's provider has too little money to finance the order. */
const PROVIDER_FUNDS_AT_CHECKOUT =
  'This loan plan can’t finance your order right now. Please choose another plan or pay directly.';
const PROVIDER_FUNDS_AT_DELIVERY =
  'We can’t complete this purchase right now because the loan provider can’t fund it. Please try again later or contact support.';

/** /api/bnpl/orders — the borrower’s orders; placing BNPL / direct orders; delivery confirmation and cancellation. */
export function bnplOrdersRoute(deps: ScriptDeps, extensions: BnplOrdersExtensions = {}) {
  const referrals = extensions.referrals ?? NO_CHECKOUT_REFERRALS;
  const points = extensions.points ?? NO_CHECKOUT_POINTS;
  const {
    prisma,
    console,
    getPhoneNumbersForAccount,
    env,
    fetch,
    requireMiniAppAuthContext,
    assertBorrowerMatches,
    isMiniAppBypassEnabled,
    areDisbursementsEnabled,
  } = deps;
  const { priceOrderItems, toOrderItemsCreate } = orderPricingScript(deps);
  const {
    checkOrderStock,
    reserveOrderStock,
    releaseOrderStock,
    commitOrderStock,
    notifyLowStockLater,
  } = stockScript(deps);
  const { validateBorrowerEligibility } = borrowerValidationScript(deps);
  const { orderUsesPoints, minLoanCents, directPaymentCompleted } = loyaltyPointsScript(deps);
  const pointsDelivery = pointsDeliveryScript(deps, points);

  /**
   * Whether the provider of this loan product has too little money to lend
   * this amount (the same rule the loan is created under on delivery).
   * Null when the product does not exist.
   */
  async function providerFundsShort(productId: string, amount: number): Promise<boolean | null> {
    const product = await prisma.loanProduct.findUnique({
      where: { id: productId },
      select: { provider: { select: { initialBalance: true } } },
    });
    if (!product) return null;
    return product.provider.initialBalance < amount;
  }

  async function GET(req: NextRequest) {
    try {
      const { searchParams } = new URL(req.url);
      const borrowerId = searchParams.get('borrowerId');
      if (!borrowerId)
        return NextResponse.json({ error: 'borrowerId is required' }, { status: 400 });
      assertBorrowerMatches(borrowerId, await requireMiniAppAuthContext());

      const orders = await prisma.order.findMany({
        where: { borrowerId },
        include: {
          merchant: {
            select: {
              id: true,
              name: true,
              contactPersonName: true,
              contactPersonPhone: true,
              contactPersonEmail: true,
              additionalContactInfo: true,
            },
          },
          loanApplication: {
            select: {
              product: {
                select: { providerId: true },
              },
            },
          },
          orderItems: {
            include: {
              item: { select: { id: true, name: true, imageUrl: true, price: true } },
              variant: true,
              optionSelections: { include: { optionValue: true } },
              discounts: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      return NextResponse.json(orders);
    } catch (error) {
      if (error instanceof MiniAppAuthError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      console.error('Error fetching borrower orders:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  /** The order answer of PUT (the merchant's contacts and the items). */
  const UPDATED_ORDER_INCLUDE = {
    merchant: {
      select: {
        id: true,
        name: true,
        contactPersonName: true,
        contactPersonPhone: true,
        contactPersonEmail: true,
        additionalContactInfo: true,
      },
    },
    orderItems: { include: { item: { select: { id: true, name: true } } } },
  } as const;

  /**
   * The customer confirms an order paid entirely with points with the code
   * sent to their phone (POST /delivery-otp): the code is used, the order
   * becomes DELIVERED and its stock leaves the shelf, in one transaction.
   * Then its points are spent, and the bank owes the merchant for them.
   */
  async function confirmPointsOrder(order: { id: string; status: string }, deliveryCode: unknown) {
    if (order.status !== 'ON_DELIVERY') {
      return NextResponse.json(
        { error: 'Order must be ON_DELIVERY to confirm delivery' },
        { status: 400 },
      );
    }
    const code = typeof deliveryCode === 'string' ? deliveryCode.trim() : '';
    if (!code) {
      return NextResponse.json(
        { error: 'Enter the delivery code we sent you.', field: 'deliveryCode' },
        { status: 400 },
      );
    }
    const outcome = await pointsDelivery.confirm(order.id, code);
    if (outcome === 'NOT_ON_DELIVERY') {
      return NextResponse.json(
        { error: 'Order must be ON_DELIVERY to confirm delivery' },
        { status: 409 },
      );
    }
    if (outcome === 'BAD_CODE') {
      return NextResponse.json(
        { error: 'Invalid or expired code.', field: 'deliveryCode' },
        { status: 400 },
      );
    }
    const updated = await prisma.order.findUnique({
      where: { id: order.id },
      include: UPDATED_ORDER_INCLUDE,
    });
    return NextResponse.json(updated);
  }

  async function PUT(req: NextRequest) {
    try {
      const { id, status, cancelReason, deliveryCode } = await req.json();
      if (!id || !status)
        return NextResponse.json({ error: 'id and status are required' }, { status: 400 });

      const validStatuses = ['DELIVERED', 'CANCELLED'];
      if (!validStatuses.includes(status)) {
        return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
      }

      const order = await prisma.order.findUnique({ where: { id } });
      if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      // Only the signed-in borrower's own orders (any phone number of their account).
      const miniAppCtx = await requireMiniAppAuthContext().catch(() => null);
      if (
        !miniAppCtx ||
        (!isMiniAppBypassEnabled() &&
          !(await getPhoneNumbersForAccount(miniAppCtx.borrowerId)).includes(
            String(order.borrowerId),
          ))
      ) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      }

      // Loyalty points on the order (its LOYALTY_POINTS discount rows): the
      // bank pays the merchant for them once the order is delivered.
      const usesPoints = await orderUsesPoints(id);

      // An order paid entirely with points has no payment: the customer's
      // delivery code is what completes it.
      if (status === 'DELIVERED' && order.paymentType === 'POINTS' && usesPoints) {
        return confirmPointsOrder(order, deliveryCode);
      }

      // A points order without loyalty points (the retired affiliate program's
      // test data) has nothing to confirm it: only its cancellation is allowed.
      if (status === 'DELIVERED' && order.paymentType === 'POINTS') {
        return NextResponse.json(
          { error: 'This order can’t be confirmed. Please cancel it and order again.' },
          { status: 400 },
        );
      }

      // A direct order paid partly with points is delivered by its payment.
      if (
        status === 'DELIVERED' &&
        order.paymentType === 'DIRECT' &&
        usesPoints &&
        !(await directPaymentCompleted(id))
      ) {
        return NextResponse.json(
          { error: 'Pay for this order first. It is marked delivered when your payment completes.' },
          { status: 400 },
        );
      }

      // Only allow delivery confirmation when order is ON_DELIVERY
      if (status === 'DELIVERED' && order.status !== 'ON_DELIVERY') {
        return NextResponse.json(
          { error: 'Order must be ON_DELIVERY to confirm delivery' },
          { status: 400 },
        );
      }

      // Only allow cancellation if order is not already delivered or cancelled
      if (status === 'CANCELLED') {
        if (order.status === 'DELIVERED') {
          return NextResponse.json({ error: 'Cannot cancel a delivered order' }, { status: 400 });
        }
        if (order.status === 'CANCELLED') {
          return NextResponse.json({ error: 'Order is already cancelled' }, { status: 400 });
        }
      }

      // The loan pays the shop when delivery is confirmed: check its provider
      // can fund it before anything changes, so the order is never marked
      // delivered (its stock committed, its points spent) without a loan.
      if (status === 'DELIVERED' && order.loanApplicationId) {
        const loanApp = await prisma.loanApplication.findUnique({
          where: { id: order.loanApplicationId },
          select: { productId: true, loanAmount: true },
        });
        if (loanApp) {
          const amount = loanApp.loanAmount || order.totalAmount;
          if (await providerFundsShort(loanApp.productId, amount)) {
            console.error(
              `Insufficient provider funds for BNPL delivery of order ${order.id}. Requested: ${amount}`,
            );
            return NextResponse.json(
              { error: PROVIDER_FUNDS_AT_DELIVERY, code: 'PROVIDER_FUNDS' },
              { status: 409 },
            );
          }
        }
      }

      const updateData: any = { status };
      if (status === 'CANCELLED') {
        updateData.cancelReason = cancelReason || 'Cancelled by borrower';
        updateData.cancelledBy = 'BORROWER';
      }

      const updated = await prisma.$transaction(async (tx) => {
        const updated = await tx.order.update({
          where: { id },
          data: updateData,
          include: {
            merchant: {
              select: {
                id: true,
                name: true,
                contactPersonName: true,
                contactPersonPhone: true,
                contactPersonEmail: true,
                additionalContactInfo: true,
              },
            },
            orderItems: { include: { item: { select: { id: true, name: true } } } },
          },
        });
        if (status === 'CANCELLED') await releaseOrderStock(tx, id);
        if (status === 'DELIVERED') await commitOrderStock(tx, id);
        return updated;
      });

      // If cancelling, also cancel the linked loan application
      if (status === 'CANCELLED' && order.loanApplicationId) {
        await prisma.loanApplication
          .update({
            where: { id: order.loanApplicationId },
            data: { status: 'CANCELLED' },
          })
          .catch(() => {});
      }

      // Loyalty points: released when cancelled, spent when delivered (never
      // fails the request; the points job settles what this misses).
      if (usesPoints && status === 'CANCELLED') await points.orderCancelled(id, updateData.cancelReason);
      if (usesPoints && status === 'DELIVERED') await points.orderDelivered(id);

      // ── When delivery is confirmed, CREATE the full loan + accounting + disbursement ──
      if (status === 'DELIVERED' && order.loanApplicationId) {
        try {
          const loanApp = await prisma.loanApplication.findUnique({
            where: { id: order.loanApplicationId },
            include: {
              product: {
                include: {
                  provider: { include: { ledgerAccounts: true } },
                },
              },
            },
          });

          if (!loanApp || !loanApp.product) {
            console.error(
              'LoanApplication or product not found for BNPL delivery:',
              order.loanApplicationId,
            );
            return NextResponse.json(updated);
          }

          const product = loanApp.product;
          const provider = product.provider;
          const loanAmount = loanApp.loanAmount || order.totalAmount;
          const disbursedDate = new Date();
          const durationDays = product.duration ?? 30;
          const dueDate = addDays(disbursedDate, durationDays);

          // (The provider's funds were checked before the order was marked delivered.)

          // Calculate service fee & tax
          const taxConfigs = await prisma.tax.findMany({ where: { status: 'ACTIVE' } });
          const tempLoanForCalc = {
            id: 'temp',
            loanAmount,
            disbursedDate,
            dueDate,
            serviceFee: 0,
            repaymentStatus: 'Unpaid' as const,
            payments: [],
            productName: product.name,
            providerName: provider.name,
            repaidAmount: 0,
            penaltyAmount: 0,
            product: product as any,
          };
          const { serviceFee: calculatedServiceFee, tax: calculatedTax } = calculateTotalRepayable(
            tempLoanForCalc as any,
            product as any,
            (taxConfigs ?? []) as any,
            disbursedDate,
          );

          // Calculate inclusive tax (deducted from principal before disbursement)
          const inclusiveTaxAmount = calculateInclusiveTax(loanAmount, (taxConfigs ?? []) as any);
          const netDisbursedAmount =
            inclusiveTaxAmount > 0 ? loanAmount - inclusiveTaxAmount : loanAmount;

          // Find ledger accounts
          const principalReceivableAccount = provider.ledgerAccounts.find(
            (acc: any) => acc.category === 'Principal' && acc.type === 'Receivable',
          );
          const serviceFeeReceivableAccount = provider.ledgerAccounts.find(
            (acc: any) => acc.category === 'ServiceFee' && acc.type === 'Receivable',
          );
          const taxReceivableAccount = provider.ledgerAccounts.find(
            (acc: any) => acc.category === 'Tax' && acc.type === 'Receivable',
          );

          if (!principalReceivableAccount) {
            console.error('Principal Receivable ledger account not found for BNPL delivery');
            return NextResponse.json(updated);
          }

          // ── Create the Loan record ──
          const createdLoan = await prisma.loan.create({
            data: {
              borrowerId: loanApp.borrowerId,
              productId: loanApp.productId,
              loanApplicationId: loanApp.id,
              loanAmount,
              disbursedDate,
              dueDate,
              serviceFee: calculatedServiceFee,
              penaltyAmount: 0,
              repaymentStatus: 'Unpaid',
              repaidAmount: 0,
              taxDeducted: inclusiveTaxAmount,
              netDisbursedAmount: netDisbursedAmount,
            },
          });

          // Link the loan to the order
          await prisma.order.update({
            where: { id: order.id },
            data: { loanId: createdLoan.id },
          });

          // ── Journal & Ledger Entries ──
          const journalEntry = await prisma.journalEntry.create({
            data: {
              providerId: provider.id,
              loanId: createdLoan.id,
              date: disbursedDate,
              description: `BNPL disbursement for ${product.name} to borrower ${loanApp.borrowerId}`,
            },
          });

          // Principal
          await prisma.ledgerEntry.createMany({
            data: [
              {
                journalEntryId: journalEntry.id,
                ledgerAccountId: principalReceivableAccount.id,
                type: 'Debit',
                amount: loanAmount,
              },
            ],
          });
          await prisma.ledgerAccount.update({
            where: { id: principalReceivableAccount.id },
            data: { balance: { increment: loanAmount } },
          });

          // Service Fee
          if (calculatedServiceFee > 0 && serviceFeeReceivableAccount) {
            await prisma.ledgerEntry.createMany({
              data: [
                {
                  journalEntryId: journalEntry.id,
                  ledgerAccountId: serviceFeeReceivableAccount.id,
                  type: 'Debit',
                  amount: calculatedServiceFee,
                },
              ],
            });
            await prisma.ledgerAccount.update({
              where: { id: serviceFeeReceivableAccount.id },
              data: { balance: { increment: calculatedServiceFee } },
            });
          }

          // Tax
          if (calculatedTax > 0.000001 && taxReceivableAccount) {
            await prisma.ledgerEntry.createMany({
              data: [
                {
                  journalEntryId: journalEntry.id,
                  ledgerAccountId: taxReceivableAccount.id,
                  type: 'Debit',
                  amount: calculatedTax,
                },
              ],
            });
            await prisma.ledgerAccount.update({
              where: { id: taxReceivableAccount.id },
              data: { balance: { increment: calculatedTax } },
            });
          }

          // Inclusive tax: record upfront deduction
          if (inclusiveTaxAmount > 0 && taxReceivableAccount) {
            const taxReceivedAccount = provider.ledgerAccounts.find(
              (acc: any) => acc.category === 'Tax' && acc.type === 'Received',
            );
            await prisma.ledgerEntry.createMany({
              data: [
                {
                  journalEntryId: journalEntry.id,
                  ledgerAccountId: taxReceivableAccount.id,
                  type: 'Debit',
                  amount: inclusiveTaxAmount,
                },
                {
                  journalEntryId: journalEntry.id,
                  ledgerAccountId: taxReceivableAccount.id,
                  type: 'Credit',
                  amount: inclusiveTaxAmount,
                },
              ],
            });
            if (taxReceivedAccount) {
              await prisma.ledgerAccount.update({
                where: { id: taxReceivedAccount.id },
                data: { balance: { increment: inclusiveTaxAmount } },
              });
              await prisma.ledgerEntry.create({
                data: {
                  journalEntryId: journalEntry.id,
                  ledgerAccountId: taxReceivedAccount.id,
                  type: 'Debit',
                  amount: inclusiveTaxAmount,
                },
              });
            }
          }

          // Deduct provider balance (net of inclusive tax)
          await prisma.loanProvider.update({
            where: { id: provider.id },
            data: { initialBalance: { decrement: netDisbursedAmount } },
          });

          // ── Create installment schedule ──
          try {
            const installmentsCount = product.installments || null;
            const repaymentIntervalDays = (product as any).repaymentIntervalDays ?? null;
            if (installmentsCount && installmentsCount > 0) {
              const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
              const interval =
                repaymentIntervalDays ??
                (Math.floor(
                  (dueDate.getTime() - disbursedDate.getTime()) /
                    (1000 * 60 * 60 * 24) /
                    installmentsCount,
                ) ||
                  0);

              let remaining = round2(Number(loanAmount));
              for (let i = 1; i <= installmentsCount; i++) {
                const isLast = i === installmentsCount;
                const amount = isLast
                  ? remaining
                  : round2(Math.floor((loanAmount / installmentsCount) * 100) / 100);
                const due = addDays(disbursedDate, interval * i);
                await prisma.loanInstallment.create({
                  data: {
                    loanId: createdLoan.id,
                    installmentNumber: i,
                    dueDate: due,
                    amount,
                    isActive: i === 1,
                  },
                });
                remaining = round2(remaining - amount);
              }
            }
          } catch (e) {
            console.error('Failed to create installments for BNPL loan:', e);
          }

          // ── Update LoanApplication status ──
          await prisma.loanApplication.update({
            where: { id: loanApp.id },
            data: { status: 'DISBURSED' },
          });

          // ── Disbursement to Merchant Account ──
          const forcedProviderId = env.FORCE_PROVIDER_ID ?? 'PRO0002';

          // Credit the merchant's account (not the borrower's)
          const merchant = await prisma.merchant.findUnique({
            where: { id: order.merchantId },
            select: { accountNumber: true, name: true },
          });
          const creditAccount = merchant?.accountNumber || '';

          if (!creditAccount) {
            console.error(
              `Merchant ${order.merchantId} has no account number for BNPL disbursement`,
            );
          }

          if (creditAccount) {
            const disbursement = await prisma.disbursementTransaction.create({
              data: {
                loanId: createdLoan.id,
                providerId: forcedProviderId,
                originalProviderId: provider.id,
                creditAccount,
                amount: netDisbursedAmount,
                disbursementStatus: 'PENDING',
                requestPayload: JSON.stringify({
                  creditAccount,
                  providerId: forcedProviderId,
                  amount: netDisbursedAmount,
                  loanId: createdLoan.id,
                  merchantId: order.merchantId,
                }),
              } as any,
            });

            // Call CBS directly instead of self-fetching /api/external/disbursement
            const cbsEnabled = await areDisbursementsEnabled();
            if (!cbsEnabled) {
              console.error('[bnpl][disbursement] Disbursements are currently disabled');
              await prisma.disbursementTransaction.update({
                where: { id: disbursement.id },
                data: {
                  disbursementStatus: 'FAILED',
                  responsePayload: JSON.stringify({
                    error: 'Disbursements are currently disabled.',
                  }),
                  rawResponse: 'Disbursements are currently disabled.',
                  statusCode: 503,
                } as any,
              });
            } else {
              const cbsApiUrl = env.EXTERNAL_DISBURSEMENT_URL;
              const cbsUser = env.EXTERNAL_API_USERNAME;
              const cbsPass = env.EXTERNAL_API_PASSWORD;
              const cbsAuth =
                cbsUser && cbsPass
                  ? 'Basic ' + Buffer.from(`${cbsUser}:${cbsPass}`).toString('base64')
                  : undefined;

              if (!cbsApiUrl) {
                console.error('[bnpl][disbursement] Missing EXTERNAL_DISBURSEMENT_URL env var');
                await prisma.disbursementTransaction.update({
                  where: { id: disbursement.id },
                  data: {
                    disbursementStatus: 'FAILED',
                    responsePayload: JSON.stringify({
                      error: 'Missing EXTERNAL_DISBURSEMENT_URL env var',
                    }),
                    rawResponse: 'Missing EXTERNAL_DISBURSEMENT_URL env var',
                  } as any,
                });
              } else {
                try {
                  const cbsRes = await fetch(cbsApiUrl, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      ...(cbsAuth ? { Authorization: cbsAuth } : {}),
                    },
                    body: JSON.stringify({
                      creditAccount,
                      providerId: forcedProviderId,
                      amount: netDisbursedAmount,
                    }),
                  });

                  const cbsTxt = await cbsRes.text().catch(() => null);
                  let cbsPayload: any = null;
                  try {
                    cbsPayload = cbsTxt ? JSON.parse(cbsTxt) : null;
                  } catch {
                    cbsPayload = cbsTxt;
                  }

                  // Extract transactionId from CBS response
                  let cbsTransactionId: string | null = null;
                  if (cbsPayload && typeof cbsPayload === 'object') {
                    cbsTransactionId =
                      cbsPayload.transactionId ??
                      cbsPayload.transactionid ??
                      cbsPayload.transaction_id ??
                      null;
                  }

                  const isSuccess = cbsRes.ok && cbsRes.status >= 200 && cbsRes.status < 300;

                  await prisma.disbursementTransaction.update({
                    where: { id: disbursement.id },
                    data: {
                      transactionId: cbsTransactionId ?? undefined,
                      disbursementStatus: isSuccess ? 'SUCCESS' : 'FAILED',
                      responsePayload:
                        typeof cbsPayload === 'string'
                          ? cbsPayload
                          : cbsPayload
                            ? JSON.stringify(cbsPayload)
                            : undefined,
                      rawResponse: cbsTxt ?? undefined,
                      statusCode: cbsRes.status,
                    } as any,
                  });

                  if (!isSuccess) {
                    console.error(
                      'CBS disbursement failed for BNPL order:',
                      id,
                      'status:',
                      cbsRes.status,
                    );
                  }
                } catch (cbsErr: any) {
                  console.error('Error calling CBS for BNPL disbursement:', cbsErr);
                  await prisma.disbursementTransaction
                    .update({
                      where: { id: disbursement.id },
                      data: {
                        disbursementStatus: 'FAILED',
                        responsePayload: JSON.stringify({
                          error: 'CBS fetch failed',
                          details: String(cbsErr?.message ?? cbsErr),
                        }),
                        rawResponse: String(cbsErr?.message ?? cbsErr),
                      } as any,
                    })
                    .catch((e: any) => console.error('Failed to mark disbursement as FAILED:', e));
                }
              }
            }
          }
        } catch (loanErr) {
          console.error('Error creating loan on BNPL delivery confirmation:', loanErr);
        }
      }

      return NextResponse.json(updated);
    } catch (error) {
      console.error('Error updating order status:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  /** The order an earlier checkout with this request id placed, as answered then; or null. */
  async function orderOfRequest(customerId: string, requestId: string) {
    let orderId: string | null;
    try {
      orderId = await points.orderOfRequest(customerId, requestId);
    } catch (error) {
      if (error instanceof CheckoutPointsRefused) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      throw error;
    }
    if (!orderId) return null;
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: PLACED_ORDER_INCLUDE,
    });
    return order ? NextResponse.json(order, { status: 200 }) : null;
  }

  async function POST(req: NextRequest) {
    try {
      const body = await req.json();
      const { borrowerId, merchantId, productId, loanAmount, creditAccount, items, paymentType } =
        body;
      const isDirectPayment = paymentType === 'DIRECT';
      // An optional referral code; without one the order is placed exactly as before.
      const referralCode =
        typeof body.referralCode === 'string' && body.referralCode.trim()
          ? body.referralCode.trim()
          : null;
      const referralInput = referralCode
        ? {
            buyerId: String(borrowerId),
            code: referralCode,
            paymentType: (isDirectPayment ? 'DIRECT' : 'BNPL') as 'DIRECT' | 'BNPL',
          }
        : null;
      // Optional loyalty points; without them the order is placed exactly as before.
      const redeemPoints =
        body.redeemPoints === undefined || body.redeemPoints === null || body.redeemPoints === 0
          ? null
          : body.redeemPoints;
      const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';

      if (!borrowerId || !merchantId || !items?.length) {
        console.error('[api/bnpl/orders] Missing required order fields', {
          borrowerId: borrowerId ?? null,
          merchantId: merchantId ?? null,
          productId: productId ?? null,
          loanAmount: loanAmount ?? null,
          creditAccount: creditAccount ?? null,
          itemCount: Array.isArray(items) ? items.length : 0,
          body,
        });
        return NextResponse.json(
          { error: 'borrowerId, merchantId, and items are required' },
          { status: 400 },
        );
      }
      try {
        assertBorrowerMatches(borrowerId, await requireMiniAppAuthContext());
      } catch (error) {
        if (error instanceof MiniAppAuthError) {
          return NextResponse.json({ error: error.message }, { status: error.status });
        }
        throw error;
      }

      if (redeemPoints !== null) {
        if (!Number.isInteger(redeemPoints) || redeemPoints <= 0) {
          return NextResponse.json(
            { error: 'Enter a whole number of points.', field: 'redeemPoints' },
            { status: 400 },
          );
        }
        if (!REQUEST_ID.test(requestId)) {
          return NextResponse.json(
            { error: 'requestId (8 to 64 letters, digits, - or _) is required with redeemPoints' },
            { status: 400 },
          );
        }
        // The app retried a checkout that went through: the same order again.
        const placedBefore = await orderOfRequest(String(borrowerId), requestId);
        if (placedBefore) return placedBefore;
      }

      if (!isDirectPayment && (!productId || !loanAmount)) {
        console.error('[api/bnpl/orders] Missing required BNPL financing fields', {
          borrowerId,
          merchantId,
          productId: productId ?? null,
          loanAmount: loanAmount ?? null,
          creditAccount: creditAccount ?? null,
          itemCount: Array.isArray(items) ? items.length : 0,
          body,
        });
        return NextResponse.json(
          { error: 'productId and loanAmount are required for BNPL orders' },
          { status: 400 },
        );
      }

      // Ensure borrower exists
      await prisma.borrower.upsert({
        where: { id: borrowerId },
        update: {},
        create: { id: borrowerId },
      });

      // Enforce eligibility before creating a BNPL order. A borrower with an
      // active BNPL order (or other outstanding financing) cannot open another.
      // Direct payments carry no credit exposure and are not gated.
      if (!isDirectPayment) {
        const eligibilityCtx = await requireMiniAppAuthContext().catch(() => null);
        const eligibility = await validateBorrowerEligibility(
          borrowerId,
          eligibilityCtx?.sessionUserId ?? undefined,
        );
        if (!eligibility.isEligible) {
          return NextResponse.json(
            {
              error: eligibility.reason,
              details: eligibility.activeFinancing,
            },
            { status: 403 },
          );
        }
      }

      // Price before creating the loan application so an invalid item does not
      // leave an orphaned PENDING_DELIVERY application behind.
      let priced;
      try {
        priced = await priceOrderItems(items);
      } catch (error) {
        if (error instanceof OrderPricingError) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
        throw error;
      }

      // Loyalty points come off last. The plan is checked against the wallet
      // and the points settings now, and again when they are reserved.
      const totalBeforePointsCents = Math.round(priced.totalAmount * 100);
      const checkoutType: 'DIRECT' | 'BNPL' = isDirectPayment ? 'DIRECT' : 'BNPL';
      let pointsPlan: { points: number; discountCents: number } | null = null;
      let minFinancedCents: number | null = null;
      if (redeemPoints !== null) {
        if (!isDirectPayment) minFinancedCents = await minLoanCents(productId);
        try {
          pointsPlan = await points.plan({
            customerId: String(borrowerId),
            paymentType: checkoutType,
            orderCents: totalBeforePointsCents,
            minFinancedCents,
            points: redeemPoints,
          });
        } catch (error) {
          if (error instanceof CheckoutPointsRefused) {
            return NextResponse.json(
              { error: error.message, field: 'redeemPoints' },
              { status: error.status },
            );
          }
          throw error;
        }
        priced = withPointsDiscount(priced, pointsPlan);
      }
      // Paid entirely with points (direct orders only: BNPL keeps something to finance).
      const orderPaymentType =
        !isDirectPayment ? 'BNPL' : pointsPlan && priced.totalAmount === 0 ? 'POINTS' : 'DIRECT';

      // The loan pays the shop for the order, so it is the order's price as
      // charged now; a discount that started or ended since the borrower saw
      // the price changes it. With points it is what is left after them.
      if (!isDirectPayment && Math.abs(Number(loanAmount) - priced.totalAmount) > 0.01) {
        return NextResponse.json(
          {
            error: `The price of this order is now ${priced.totalAmount.toFixed(2)} ETB. Please review it and try again.`,
            totalAmount: priced.totalAmount,
          },
          { status: 409 },
        );
      }

      // Refuse what stock cannot supply before a loan application exists for it.
      const stockProblem = await checkOrderStock(priced.lines);
      if (stockProblem) return NextResponse.json({ error: stockProblem }, { status: 409 });

      // The customer learns now, not when confirming delivery, that the plan's
      // provider has too little money to finance this order.
      if (!isDirectPayment) {
        const short = await providerFundsShort(String(productId), priced.totalAmount);
        if (short === null) {
          return NextResponse.json({ error: 'Loan product not found' }, { status: 400 });
        }
        if (short) {
          console.error(
            `Insufficient provider funds for BNPL order. Product: ${productId}, Requested: ${priced.totalAmount}`,
          );
          return NextResponse.json(
            { error: PROVIDER_FUNDS_AT_CHECKOUT, code: 'PROVIDER_FUNDS', field: 'productId' },
            { status: 409 },
          );
        }
      }

      // A referral code that can't be used is refused before anything is created.
      if (referralInput) {
        try {
          await referrals.check(referralInput);
        } catch (error) {
          if (error instanceof CheckoutReferralRefused) {
            return NextResponse.json(
              { error: error.message, field: 'referralCode' },
              { status: error.status },
            );
          }
          throw error;
        }
      }

      // ── Create a LoanApplication with PENDING_DELIVERY status (BNPL only) ──
      // No loan is created yet — that happens on delivery confirmation.
      let loanApplication: any = null;
      if (!isDirectPayment) {
        loanApplication = await prisma.loanApplication.create({
          data: {
            borrowerId,
            productId,
            loanAmount,
            status: 'PENDING_DELIVERY',
          },
        });
      }

      let placed;
      try {
        // The order and its stock reservation stand or fall together (run again
        // when SQL Server picks it as a deadlock victim). Only the id is read
        // back here: reading the lines inside the transaction could deadlock
        // with another order placed at the same moment (see below).
        placed = await orderTransaction(prisma, async (tx) => {
          const order = await tx.order.create({
            data: {
              borrowerId,
              merchantId,
              loanApplicationId: loanApplication?.id || null,
              totalAmount: priced.totalAmount,
              paymentType: orderPaymentType,
              status: priced.requiresConfirmation ? 'PENDING_MERCHANT_CONFIRMATION' : 'ON_DELIVERY',
              orderItems: { create: toOrderItemsCreate(priced) },
            },
            select: { id: true },
          });
          const lowStock = await reserveOrderStock(tx, order.id);
          // The code is checked again and recorded with the order: both or neither.
          if (referralInput) await referrals.attach({ ...referralInput, orderId: order.id }, tx);
          // The points are reserved with the order (the wallet row is locked):
          // both or neither.
          if (pointsPlan) {
            await points.reserve(
              {
                customerId: String(borrowerId),
                paymentType: checkoutType,
                orderCents: totalBeforePointsCents,
                minFinancedCents,
                orderId: order.id,
                requestId,
                plan: pointsPlan,
                orderPaymentType,
              },
              tx,
            );
          }
          return { order, lowStock };
        });
      } catch (error) {
        const cancelLoanApplication = async () => {
          if (loanApplication) {
            await prisma.loanApplication
              .update({ where: { id: loanApplication.id }, data: { status: 'CANCELLED' } })
              .catch(() => {});
          }
        };
        if (error instanceof CheckoutPointsRefused) {
          await cancelLoanApplication();
          return NextResponse.json(
            { error: error.message, field: 'redeemPoints' },
            { status: error.status },
          );
        }
        // The same checkout placed at the same moment by a retry: answer with that order.
        if (pointsPlan && isUniqueViolation(error)) {
          const placedBefore = await orderOfRequest(String(borrowerId), requestId).catch(() => null);
          if (placedBefore) {
            await cancelLoanApplication();
            return placedBefore;
          }
        }
        if (error instanceof CheckoutReferralRefused) {
          if (loanApplication) {
            await prisma.loanApplication
              .update({ where: { id: loanApplication.id }, data: { status: 'CANCELLED' } })
              .catch(() => {});
          }
          return NextResponse.json(
            { error: error.message, field: 'referralCode' },
            { status: error.status },
          );
        }
        if (error instanceof OutOfStockError) {
          // Another order took the stock between the check above and now.
          if (loanApplication) {
            await prisma.loanApplication
              .update({ where: { id: loanApplication.id }, data: { status: 'CANCELLED' } })
              .catch(() => {});
          }
          return NextResponse.json({ error: error.message }, { status: 409 });
        }
        throw error;
      }
      notifyLowStockLater(placed.lowStock);

      // The placed order with its lines, read once it is committed.
      const order = await withDeadlockRetry(
        () =>
          prisma.order.findUniqueOrThrow({
            where: { id: placed.order.id },
            include: PLACED_ORDER_INCLUDE,
          }),
        false,
      );
      return NextResponse.json(order, { status: 201 });
    } catch (error) {
      console.error('Error creating order:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET, PUT, POST };
}

export type BnplOrdersRoute = ReturnType<typeof bnplOrdersRoute>;
