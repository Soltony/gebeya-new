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
import { transfersScript } from '#modules/affiliates/infrastructure/scripts/transfers.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const DEFAULT_PAGE_SIZE = 20;

const MAX_PAGE_SIZE = 100;

/** /api/merchants/orders — orders for merchants and admins; status changes. */
export function merchantOrdersRoute(deps: ScriptDeps) {
  const { prisma, createAuditLog, console, getUserFromSession } = deps;
  const { notifyOrderUpdate } = customerNotificationsScript(deps);
  const { syncOrderStock, notifyLowStockLater } = stockScript(deps);
  const { releasePointsOrder } = transfersScript(deps);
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
      if (user.merchantId) where.merchantId = user.merchantId;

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
                    discounts: { select: { name: true, scope: true, amount: true } },
                  },
                },
              },
              orderBy: { createdAt: 'desc' },
              skip: (safePage - 1) * pageSize,
              take: pageSize,
            });

      return NextResponse.json({
        data: orders,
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

      // Merchant users can only update their own orders
      if (user.merchantId && order.merchantId !== user.merchantId) {
        return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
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

      // A cancelled points order gives the customer's points back (the
      // affiliate payouts job catches it if this fails).
      if (status === 'CANCELLED' && order.paymentType === 'POINTS' && order.status !== 'CANCELLED') {
        await releasePointsOrder(id, updateData.cancelReason, user.id).catch((e) =>
          console.error('Failed to return points of cancelled order:', e),
        );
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
