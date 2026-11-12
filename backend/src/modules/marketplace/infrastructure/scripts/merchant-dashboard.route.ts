/* Moved from gebeya/src/app/api/merchants/dashboard/route.ts (see gebeya-core/infrastructure/script-deps.ts). */
import { NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { startOfDay, endOfDay, subDays, format } from 'date-fns';
import { stockScript } from '#modules/marketplace/infrastructure/scripts/stock.script.js';
import { isLoyaltyPointsDiscount } from '#modules/marketplace/domain/points-discount.js';
import { bankPaysTotals, type BankPaysTotals } from '#modules/marketplace/domain/bank-funding.js';
import { bankFundingScript } from '#modules/marketplace/infrastructure/scripts/bank-funding.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/merchants/dashboard — the merchant’s sales dashboard. */
export function merchantDashboardRoute(deps: ScriptDeps) {
  const { prisma, console, getUserFromSession } = deps;
  const { listStockLevels } = stockScript(deps);
  const { settlementsOfMerchant } = bankFundingScript(deps);
  async function GET() {
    const user = await getUserFromSession();
    if (!user || !user.permissions?.['merchant-dashboard']?.read) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    const merchantId = user.merchantId;
    if (!merchantId) {
      // User has merchant role but no merchant assigned - return empty dashboard
      return NextResponse.json({
        totalOrders: 0,
        totalRevenue: 0,
        todaysOrders: 0,
        todaysRevenue: 0,
        pendingOrders: 0,
        deliveredOrders: 0,
        totalItems: 0,
        activeItems: 0,
        revenueByDay: [],
        topItems: [],
        recentOrders: [],
        ordersByStatus: { pending: 0, confirmed: 0, delivered: 0, cancelled: 0 },
        paymentTypeBreakdown: { bnpl: 0, direct: 0, points: 0 },
        lowStock: [],
        loyaltyPoints: { totalDiscount: 0, todaysDiscount: 0, orderValueBeforePoints: 0 },
        bankPays: { toCome: 0, paid: 0, afterDelivery: 0 },
      });
    }

    try {
      const now = new Date();
      const todayStart = startOfDay(now);
      const todayEnd = endOfDay(now);

      // Fetch all orders for this merchant
      const orders = await prisma.order.findMany({
        where: { merchantId },
        include: {
          orderItems: {
            include: {
              item: true,
              // Bank-funded: the bank's discounts and loyalty points.
              discounts: {
                where: { scope: 'BANK' },
                select: { id: true, scope: true, type: true, discountRuleId: true, amount: true },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      // Loyalty points the customer used: bank-funded, owed to the merchant
      // through Discount Settlements. Revenue is net of them, as of bank discounts.
      const round2 = (v: number) => Math.round(v * 100) / 100;
      const pointsDiscountOf = (o: (typeof orders)[number]) =>
        round2(
          o.orderItems.reduce(
            (sum, oi) =>
              sum + oi.discounts.filter(isLoyaltyPointsDiscount).reduce((s, d) => s + d.amount, 0),
            0,
          ),
        );

      const totalOrders = orders.length;
      const confirmedOrders = orders.filter(
        (o) => o.status === 'DELIVERED' || o.status === 'ON_DELIVERY' || o.status === 'CONFIRMED',
      ).length;
      const pendingOrders = orders.filter(
        (o) => o.status === 'PENDING_MERCHANT_CONFIRMATION',
      ).length;
      const cancelledOrders = orders.filter((o) => o.status === 'CANCELLED').length;
      const deliveredOrders = orders.filter((o) => o.status === 'DELIVERED').length;

      // Total revenue (from delivered orders)
      const totalRevenue = orders
        .filter((o) => o.status === 'DELIVERED')
        .reduce((sum, o) => sum + o.totalAmount, 0);

      // Today's orders
      const todaysOrders = orders.filter((o) => {
        const d = new Date(o.createdAt);
        return d >= todayStart && d <= todayEnd;
      });
      const todaysRevenue = todaysOrders
        .filter((o) => o.status === 'DELIVERED')
        .reduce((sum, o) => sum + o.totalAmount, 0);

      const totalPointsDiscount = round2(
        orders
          .filter((o) => o.status === 'DELIVERED')
          .reduce((sum, o) => sum + pointsDiscountOf(o), 0),
      );
      const todaysPointsDiscount = round2(
        todaysOrders
          .filter((o) => o.status === 'DELIVERED')
          .reduce((sum, o) => sum + pointsDiscountOf(o), 0),
      );

      // Revenue over last 30 days for chart
      const revenueByDay: { date: string; revenue: number; orders: number }[] = [];
      for (let i = 29; i >= 0; i--) {
        const day = subDays(now, i);
        const dayStart = startOfDay(day);
        const dayEnd = endOfDay(day);
        const dayOrders = orders.filter((o) => {
          const d = new Date(o.createdAt);
          return d >= dayStart && d <= dayEnd;
        });
        revenueByDay.push({
          date: format(day, 'MMM dd'),
          revenue: dayOrders
            .filter((o) => o.status === 'DELIVERED')
            .reduce((sum, o) => sum + o.totalAmount, 0),
          orders: dayOrders.length,
        });
      }

      // Top selling items
      const itemSales: Record<string, { name: string; quantity: number; revenue: number }> = {};
      for (const order of orders.filter((o) => o.status === 'DELIVERED')) {
        for (const oi of order.orderItems) {
          const key = oi.itemId;
          if (!itemSales[key]) {
            itemSales[key] = { name: oi.item?.name || 'Unknown', quantity: 0, revenue: 0 };
          }
          itemSales[key].quantity += oi.quantity;
          itemSales[key].revenue += oi.lineTotal;
        }
      }
      const topItems = Object.values(itemSales)
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 5);

      // Items count
      const totalItems = await prisma.item.count({
        where: { merchantId, status: { not: 'DELETED' } },
      });
      const activeItems = await prisma.item.count({ where: { merchantId, status: 'ACTIVE' } });

      // Recent orders (last 10)
      const recentOrders = orders.slice(0, 10).map((o) => ({
        id: o.id,
        status: o.status,
        totalAmount: o.totalAmount,
        pointsDiscount: pointsDiscountOf(o),
        paymentType: o.paymentType,
        itemCount: o.orderItems.length,
        createdAt: o.createdAt,
      }));

      // Order status breakdown
      const ordersByStatus = {
        pending: pendingOrders,
        confirmed: confirmedOrders,
        delivered: deliveredOrders,
        cancelled: cancelledOrders,
      };

      // Payment type breakdown
      const bnplOrders = orders.filter((o) => o.paymentType === 'BNPL').length;
      const directOrders = orders.filter((o) => o.paymentType === 'DIRECT').length;
      const pointsOrders = orders.filter((o) => o.paymentType === 'POINTS').length;

      // Tracked items at or below their low-stock alert, emptiest first.
      const lowStock = (await listStockLevels({ item: { merchantId, trackInventory: true } }))
        .filter((level) => level.low)
        .sort((a, b) => a.available - b.available)
        .slice(0, 10)
        .map((level) => ({
          itemId: level.itemId,
          itemName: level.itemName,
          label: level.label,
          locationName: level.locationName,
          available: level.available,
          lowStockThreshold: level.lowStockThreshold,
        }));

      // What the bank pays the merchant (bank discounts and loyalty points),
      // by where it stands in Discount Settlements. Left out if it can't be read.
      let bankPays: BankPaysTotals | null = null;
      try {
        bankPays = bankPaysTotals(
          orders.map((o) => ({
            status: o.status,
            discounts: o.orderItems.flatMap((oi) => oi.discounts),
          })),
          await settlementsOfMerchant(merchantId),
        );
      } catch (error) {
        console.error('Could not read discount settlements for the dashboard:', error);
      }

      return NextResponse.json({
        totalOrders,
        totalRevenue,
        todaysOrders: todaysOrders.length,
        todaysRevenue,
        pendingOrders,
        deliveredOrders,
        totalItems,
        activeItems,
        revenueByDay,
        topItems,
        recentOrders,
        ordersByStatus,
        paymentTypeBreakdown: { bnpl: bnplOrders, direct: directOrders, points: pointsOrders },
        lowStock,
        // Delivered orders: what the bank owes for points, and the order value before them.
        loyaltyPoints: {
          totalDiscount: totalPointsDiscount,
          todaysDiscount: todaysPointsDiscount,
          orderValueBeforePoints: round2(totalRevenue + totalPointsDiscount),
        },
        bankPays,
      });
    } catch (error) {
      console.error('Error fetching merchant dashboard:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET };
}

export type MerchantDashboardRoute = ReturnType<typeof merchantDashboardRoute>;
