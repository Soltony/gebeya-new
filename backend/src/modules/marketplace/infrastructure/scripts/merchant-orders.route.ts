/* Moved from gebeya/src/app/api/merchants/orders/route.ts (see gebeya-core/infrastructure/script-deps.ts). */
import {
  after,
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import type { Prisma } from '#generated/prisma/client.js';
import {
  OutOfStockError,
  stockScript,
} from '#modules/marketplace/infrastructure/scripts/stock.script.js';
import { customerNotificationsScript } from '#modules/storefront/infrastructure/scripts/customer-notifications.script.js';
import { loyaltyPointsScript } from '#modules/marketplace/infrastructure/scripts/loyalty-points.script.js';
import { bankFundingScript } from '#modules/marketplace/infrastructure/scripts/bank-funding.script.js';
import { bankPaysOf, type FundingSettlement } from '#modules/marketplace/domain/bank-funding.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  NO_CHECKOUT_POINTS,
  type CheckoutPoints,
} from '#modules/marketplace/application/checkout-points.port.js';

/** Optional order steps provided by other modules. */
export interface MerchantOrdersExtensions {
  /** Loyalty points on orders (modules/points): released on cancel, spent on delivery. */
  points?: CheckoutPoints;
}

const DEFAULT_PAGE_SIZE = 20;

const MAX_PAGE_SIZE = 100;

/** /api/merchants/orders — orders for merchants and admins; status changes. */
export function merchantOrdersRoute(deps: ScriptDeps, extensions: MerchantOrdersExtensions = {}) {
  const points = extensions.points ?? NO_CHECKOUT_POINTS;
  const { prisma, createAuditLog, console, getUserFromSession } = deps;
  const { orderUsesPoints, directPaymentCompleted } = loyaltyPointsScript(deps);
  const { notifyOrderUpdate } = customerNotificationsScript(deps);
  const { syncOrderStock, notifyLowStockLater } = stockScript(deps);
  const { settlementsOfOrders } = bankFundingScript(deps);
  function parsePositiveInt(value: string | null, fallback: number) {
    const parsed = Number.parseInt(value || '', 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      return fallback;
    }

    return parsed;
  }

  async function GET(req: NextRequest) {
    const user = await getUserFromSession();
    // Orders carry customers' names, phones and addresses: the Merchants (or Orders) module only.
    if (!user || !(user.permissions?.['merchants']?.read || user.permissions?.['orders']?.read)) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const { searchParams } = new URL(req.url);
      const merchantId = searchParams.get('merchantId');
      const page = parsePositiveInt(searchParams.get('page'), 1);
      const pageSize = Math.min(
        MAX_PAGE_SIZE,
        parsePositiveInt(searchParams.get('pageSize'), DEFAULT_PAGE_SIZE),
      );
      const search = searchParams.get('search')?.trim() || '';
      const status = searchParams.get('status')?.trim() || '';
      const paymentType = searchParams.get('paymentType')?.trim() || '';

      const where: Prisma.OrderWhereInput = {};

      if (merchantId) where.merchantId = merchantId;
      // Merchant users: their merchant's orders; branch staff: their branch's merchants' orders.
      if (user.merchantId) where.merchantId = user.merchantId;
      else if (user.branchId) where.merchant = { branchId: user.branchId };

      if (status && status !== 'ALL') {
        where.status = status;
      }

      if (paymentType && paymentType !== 'ALL') {
        where.paymentType = paymentType;
      }

      if (search) {
        where.OR = [
          { id: { contains: search } },
          { borrowerId: { contains: search } },
          { merchant: { name: { contains: search } } },
          {
            orderItems: {
              some: {
                item: {
                  name: { contains: search },
                },
              },
            },
          },
        ];
      }

      const total = await prisma.order.count({ where });
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.min(page, totalPages);

      const orders =
        total === 0
          ? []
          : await prisma.order.findMany({
              where,
              select: {
                id: true,
                borrowerId: true,
                totalAmount: true,
                currency: true,
                paymentType: true,
                channel: true,
                status: true,
                cancelReason: true,
                // Paid when ordered ("Buy now"): the merchant delivers, then marks it delivered.
                prepaid: true,
                // A completed payment, so the merchant does not collect it again.
                directPendingPayments: {
                  where: { status: 'COMPLETED' },
                  select: { amount: true, completedAt: true, method: true },
                  orderBy: { completedAt: 'desc' },
                  take: 1,
                },
                createdAt: true,
                merchant: {
                  select: {
                    id: true,
                    name: true,
                  },
                },
                orderItems: {
                  select: {
                    id: true,
                    item: {
                      select: {
                        name: true,
                      },
                    },
                    optionSelections: {
                      select: {
                        id: true,
                        optionValue: {
                          select: {
                            label: true,
                            group: {
                              select: {
                                name: true,
                              },
                            },
                          },
                        },
                      },
                    },
                    // Where the line's stock is held or came from.
                    stockAllocations: {
                      where: { status: { not: 'RELEASED' } },
                      select: { locationName: true, quantity: true, status: true },
                    },
                    // What came off the line, and who funds it (BANK or MERCHANT).
                    discounts: {
                      select: {
                        id: true,
                        name: true,
                        scope: true,
                        type: true,
                        discountRuleId: true,
                        amount: true,
                      },
                    },
                  },
                },
              },
              orderBy: { createdAt: 'desc' },
              skip: (safePage - 1) * pageSize,
              take: pageSize,
            });

      // What the bank pays the merchant for each order (bank discounts and
      // loyalty points) and where that payment stands in Discount Settlements.
      // Without it the screen shows the discounts only, as before.
      let settlements: Map<string, FundingSettlement> | null = null;
      try {
        settlements = await settlementsOfOrders(orders.map((o) => o.id));
      } catch (error) {
        console.error('Could not read discount settlements for orders:', error);
      }
      // The payment as the screen shows it ("Paid online"), not the attempt rows.
      const withPayment = orders.map(({ directPendingPayments, ...o }) => {
        const paid = directPendingPayments[0];
        return {
          ...o,
          paidOnline: paid
            ? {
                amount: paid.amount,
                paidAt: paid.completedAt?.toISOString() ?? null,
                method: paid.method,
              }
            : null,
        };
      });
      const data = settlements
        ? withPayment.map((o) => ({
            ...o,
            bankPays: bankPaysOf(
              o.status,
              o.orderItems.flatMap((line) => line.discounts),
              settlements,
            ),
          }))
        : withPayment;

      return NextResponse.json({
        data,
        // Who is looking: a merchant's own orders ("the bank pays you") or staff.
        viewer: user.merchantId ? 'MERCHANT' : 'STAFF',
        pagination: {
          page: safePage,
          pageSize,
          total,
          totalPages,
          hasNextPage: safePage < totalPages,
          hasPreviousPage: safePage > 1,
        },
      });
    } catch (error) {
      console.error('Error fetching orders:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  async function PUT(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user || !user.permissions?.['orders']?.update) {
      // Also allow merchants to update their orders
      if (!user?.permissions?.['merchants']?.update) {
        return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
      }
    }

    try {
      const { id, status, cancelReason } = await req.json();
      if (!id || !status)
        return NextResponse.json({ error: 'ID and status are required' }, { status: 400 });

      const validStatuses = [
        'PENDING_MERCHANT_CONFIRMATION',
        'ON_DELIVERY',
        'DELIVERED',
        'CANCELLED',
      ];
      if (!validStatuses.includes(status)) {
        return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
      }

      const order = await prisma.order.findUnique({ where: { id } });
      if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

      // Merchant users can only update their own orders, branch staff their branch's merchants'.
      if (user.merchantId && order.merchantId !== user.merchantId) {
        return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
      }
      if (!user.merchantId && user.branchId) {
        const merchant = await prisma.merchant.findUnique({
          where: { id: order.merchantId },
          select: { branchId: true },
        });
        if (merchant?.branchId !== user.branchId) {
          return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
        }
      }

      // A delivered order is final (the screen never moves one back): its loan
      // is out and its bank discounts are owed to the merchant (discount settlements).
      if (order.status === 'DELIVERED' && status !== 'DELIVERED') {
        return NextResponse.json(
          {
            error:
              status === 'CANCELLED'
                ? 'Cannot cancel a delivered order'
                : 'A delivered order can’t change status',
          },
          { status: 400 },
        );
      }

      if (order.paymentType === 'POINTS') {
        // Points orders pay the merchant from the affiliate account, so only the
        // customer's delivery code can complete them.
        if (status === 'DELIVERED') {
          return NextResponse.json(
            { error: 'The customer confirms points orders with their delivery code.' },
            { status: 400 },
          );
        }
        // Its points went back to the customer when it was cancelled.
        if (order.status === 'CANCELLED' && status !== 'CANCELLED') {
          return NextResponse.json(
            {
              error:
                "A cancelled points order can't be reopened: its points were returned. The customer can order again.",
            },
            { status: 400 },
          );
        }
      }

      // A pay-later order is delivered by the customer confirming it: that is
      // what checks the loan provider's funds, creates the loan and pays the
      // shop. Marked delivered here, the customer would keep the goods with no loan.
      if (
        status === 'DELIVERED' &&
        order.status !== 'DELIVERED' &&
        (order.paymentType === 'BNPL' || order.loanApplicationId)
      ) {
        return NextResponse.json(
          {
            error:
              'The customer confirms delivery of pay-later orders. Their loan is created, and the shop paid, when they do.',
          },
          { status: 400 },
        );
      }

      // Loyalty points on the order: the bank pays the merchant for them once
      // the order is delivered, so delivery needs the order's money first.
      const usesPoints = await orderUsesPoints(id);
      if (usesPoints) {
        if (order.status === 'CANCELLED' && status !== 'CANCELLED') {
          return NextResponse.json(
            {
              error:
                "A cancelled order paid partly with points can't be reopened: its points were returned. The customer can order again.",
            },
            { status: 400 },
          );
        }
        if (
          status === 'DELIVERED' &&
          order.status !== 'DELIVERED' &&
          order.paymentType === 'DIRECT' &&
          !(await directPaymentCompleted(id))
        ) {
          return NextResponse.json(
            {
              error:
                'This order is paid partly with points. It is marked delivered when the customer’s payment completes.',
            },
            { status: 400 },
          );
        }
      }

      const updateData: any = { status };
      if (status === 'CANCELLED') {
        updateData.cancelReason = cancelReason || 'Item not available';
        updateData.cancelledBy = 'MERCHANT';
      }

      let updated;
      try {
        const result = await prisma.$transaction(async (tx) => {
          const updated = await tx.order.update({
            where: { id },
            data: updateData,
            include: { merchant: true, orderItems: { include: { item: true } } },
          });
          return { updated, lowStock: await syncOrderStock(tx, id, status, user.id) };
        });
        updated = result.updated;
        notifyLowStockLater(result.lowStock);
      } catch (error) {
        // Reopening a cancelled order needs its stock back.
        if (error instanceof OutOfStockError) {
          return NextResponse.json({ error: error.message }, { status: 409 });
        }
        throw error;
      }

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
      if (usesPoints && status === 'CANCELLED' && order.status !== 'CANCELLED')
        await points.orderCancelled(id, updateData.cancelReason);
      if (usesPoints && status === 'DELIVERED' && order.status !== 'DELIVERED')
        await points.orderDelivered(id);

      // A paid "Buy now" order cancelled: the customer's money must go back,
      // which operations do by hand, as for money that reached a cancelled order.
      if (status === 'CANCELLED' && order.status !== 'CANCELLED' && order.prepaid) {
        const paid = await prisma.directPendingPayment.findFirst({
          where: { orderId: id, status: 'COMPLETED' },
          select: { transactionId: true, amount: true, method: true },
        });
        if (paid) {
          console.error('[merchant-orders] paid order cancelled: refund the customer', {
            orderId: id,
            transactionRef: paid.transactionId,
          });
          await createAuditLog({
            actorId: user.id,
            action: 'DIRECT_PAYMENT_NEEDS_REFUND',
            entity: 'ORDER',
            entityId: id,
            details: {
              reason: 'ORDER_CANCELLED',
              amount: paid.amount,
              method: paid.method,
              transactionRef: paid.transactionId,
              cancelledBy: 'MERCHANT',
            },
          });
        }
      }

      await createAuditLog({
        actorId: user.id,
        action: 'UPDATE_ORDER_STATUS',
        entity: 'Order',
        entityId: id,
        details: JSON.stringify({ status, cancelReason }),
      });

      // Telegram customers hear about it in the bot chat, web shop customers by SMS.
      if ((order.channel === 'TELEGRAM' || order.channel === 'WEB') && order.status !== status) {
        after(() => notifyOrderUpdate(id, 'STATUS_CHANGED'));
      }

      return NextResponse.json(updated);
    } catch (error) {
      console.error('Error updating order:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET, PUT };
}

export type MerchantOrdersRoute = ReturnType<typeof merchantOrdersRoute>;
