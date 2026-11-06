/* Moved from gebeya/src/app/api/inventory/route.ts (see gebeya-core/infrastructure/script-deps.ts). */
import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { ScriptUser } from '#modules/gebeya-core/infrastructure/script-session.js';
import {
  describeCombination,
  parseStockQuantity,
  planStockCounts,
} from '#modules/marketplace/domain/combination-inventory.js';
import {
  StockCountError,
  idsOfKey,
  stockScript,
  toStockGroups,
  valueLabels,
} from '#modules/marketplace/infrastructure/scripts/stock.script.js';

/** Merchant users reach only their own items; branch users those of their branch's merchants. */
export function stockItemScope(user: ScriptUser) {
  if (user.merchantId) return { merchantId: user.merchantId };
  if (user.branchId) return { merchant: { branchId: user.branchId } };
  return undefined;
}

/** /api/inventory — stock per attribute combination and location. */
export function inventoryRoute(deps: ScriptDeps) {
  const { prisma, createAuditLog, console, getUserFromSession } = deps;
  const { setOnHand, removeLevel, listStockLevels } = stockScript(deps);

  function canManageItem(
    user: ScriptUser,
    item: { merchantId: string; merchant: { branchId: string | null } },
  ) {
    if (user.merchantId) return item.merchantId === user.merchantId;
    if (user.branchId) return item.merchant.branchId === user.branchId;
    return true;
  }

  /**
   * GET /api/inventory?itemId=&merchantId=&locationId=&lowOnly=1
   * Stock rows (see listStockLevels); lowOnly keeps tracked items' rows at or
   * below their low-stock threshold.
   */
  async function GET(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user || !(user.permissions?.['merchants']?.read || user.permissions?.['branch']?.read)) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const { searchParams } = new URL(req.url);
      const itemId = searchParams.get('itemId');
      const merchantId = searchParams.get('merchantId');
      const locationId = searchParams.get('locationId');
      const where: any = { item: { ...stockItemScope(user) } };
      if (itemId) where.itemId = itemId;
      if (locationId) where.locationId = locationId;
      if (merchantId && !user.merchantId) where.item.merchantId = merchantId;

      let levels = await listStockLevels(where);
      if (searchParams.get('lowOnly') === '1') {
        levels = levels.filter((l) => l.trackInventory && l.low);
      }
      return NextResponse.json({ levels });
    } catch (error) {
      console.error('Error fetching inventory:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  /**
   * POST /api/inventory — a stock count for one item, applied at once (stock
   * is not part of the item's approval):
   *
   *   { itemId, reason, counts: [{ locationId, optionValueIds, quantityOnHand }],
   *     remove: [levelId], lowStockThreshold?: number | null }
   *
   * Counts not sent are left alone. Everything is checked first and written
   * in one transaction with its StockMovement history, so a refused count
   * leaves the stock as it was.
   */
  async function POST(req: NextRequest) {
    const user = await getUserFromSession();
    if (
      !user ||
      !(user.permissions?.['merchants']?.create || user.permissions?.['branch']?.create)
    ) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const body = await req.json();
      if (typeof body?.itemId !== 'string' || !body.itemId) {
        return NextResponse.json({ error: 'itemId is required' }, { status: 400 });
      }

      const item = await prisma.item.findUnique({
        where: { id: body.itemId },
        select: {
          id: true,
          merchantId: true,
          status: true,
          merchant: { select: { branchId: true } },
          optionGroups: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              name: true,
              status: true,
              values: {
                orderBy: { createdAt: 'asc' },
                select: { id: true, label: true, status: true },
              },
            },
          },
        },
      });
      // A DELETED item survives only to keep past orders readable.
      if (!item || item.status === 'DELETED') {
        return NextResponse.json({ error: 'Item not found' }, { status: 404 });
      }
      if (!canManageItem(user, item)) {
        return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
      }

      const reason =
        (typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '') || 'Stock count';

      let lowStockThreshold: number | null | undefined;
      if ('lowStockThreshold' in body) {
        lowStockThreshold = parseStockQuantity(body.lowStockThreshold);
        if (body.lowStockThreshold === null || body.lowStockThreshold === '') {
          lowStockThreshold = null;
        } else if (lowStockThreshold === null) {
          return NextResponse.json(
            { error: 'The low-stock alert must be a whole number of 0 or more.' },
            { status: 400 },
          );
        }
      }

      const inputs: unknown[] = Array.isArray(body.counts) ? body.counts : [];
      const locationIds = [
        ...new Set(
          inputs
            .map((c: any) => c?.locationId)
            .filter((id): id is string => typeof id === 'string' && !!id),
        ),
      ];
      const locations = locationIds.length
        ? await prisma.stockLocation.findMany({
            where: { id: { in: locationIds } },
            select: { id: true, name: true, merchantId: true },
          })
        : [];
      const plan = planStockCounts(
        { merchantId: item.merchantId, groups: toStockGroups(item.optionGroups) },
        locations,
        inputs,
      );
      if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 400 });

      const removeIds: string[] = Array.isArray(body.remove)
        ? body.remove.filter((id: unknown): id is string => typeof id === 'string')
        : [];
      const toRemove = removeIds.length
        ? await prisma.combinationInventoryLevel.findMany({
            where: { id: { in: removeIds }, itemId: item.id },
            select: {
              id: true,
              locationId: true,
              combinationKey: true,
              location: { select: { name: true } },
            },
          })
        : [];
      if (toRemove.length !== new Set(removeIds).size) {
        return NextResponse.json(
          { error: 'Some stock was already removed. Reload the page.' },
          { status: 400 },
        );
      }

      const labels = valueLabels(item.optionGroups);
      const meta = { reason, actorId: user.id };
      const { changed } = await prisma.$transaction(async (tx) => {
        let changed = 0;
        for (const count of plan.counts) {
          if (await setOnHand(tx, { itemId: item.id, ...count }, meta)) {
            changed++;
          }
        }
        for (const level of toRemove) {
          await removeLevel(
            tx,
            {
              id: level.id,
              itemId: item.id,
              locationId: level.locationId,
              locationName: level.location.name,
              combinationKey: level.combinationKey,
              label: describeCombination(labels, idsOfKey(level.combinationKey)),
            },
            meta,
          );
        }
        if (lowStockThreshold !== undefined) {
          await tx.item.update({ where: { id: item.id }, data: { lowStockThreshold } });
        }
        return { changed };
      });

      await createAuditLog({
        actorId: user.id,
        action: 'UPDATE_STOCK',
        entity: 'Item',
        entityId: item.id,
        details: JSON.stringify({
          reason,
          changed,
          removed: toRemove.length,
          ...(lowStockThreshold !== undefined ? { lowStockThreshold } : {}),
        }),
      });
      return NextResponse.json({ changed, removed: toRemove.length });
    } catch (error) {
      if (error instanceof StockCountError) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      console.error('Error updating inventory:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET, POST };
}

/** /api/inventory/movements — the stock history. */
export function inventoryMovementsRoute(deps: ScriptDeps) {
  const { prisma, console, getUserFromSession } = deps;

  /** GET /api/inventory/movements?itemId=&merchantId=&locationId=&orderId=&take= (newest first). */
  async function GET(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user || !(user.permissions?.['merchants']?.read || user.permissions?.['branch']?.read)) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const { searchParams } = new URL(req.url);
      const where: any = { item: { ...stockItemScope(user) } };
      for (const key of ['itemId', 'locationId', 'orderId'] as const) {
        const value = searchParams.get(key);
        if (value) where[key] = value;
      }
      const merchantId = searchParams.get('merchantId');
      if (merchantId && !user.merchantId) where.item.merchantId = merchantId;
      const take = Math.min(Math.max(Number(searchParams.get('take')) || 100, 1), 500);

      const movements = await prisma.stockMovement.findMany({
        where,
        include: { item: { select: { name: true, merchant: { select: { name: true } } } } },
        orderBy: { createdAt: 'desc' },
        take,
      });

      const actorIds = [
        ...new Set(movements.map((m) => m.actorId).filter((id): id is string => !!id)),
      ];
      const actors = actorIds.length
        ? await prisma.user.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, fullName: true },
          })
        : [];
      const actorName = new Map(actors.map((a) => [a.id, a.fullName]));

      return NextResponse.json({
        movements: movements.map(({ item, ...m }) => ({
          ...m,
          itemName: item.name,
          merchantName: item.merchant.name,
          actorName: m.actorId ? (actorName.get(m.actorId) ?? null) : null,
        })),
      });
    } catch (error) {
      console.error('Error fetching stock history:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET };
}

export type InventoryRoute = ReturnType<typeof inventoryRoute>;
