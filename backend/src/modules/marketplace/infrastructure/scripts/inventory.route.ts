/* Moved from gebeya/src/app/api/inventory/route.ts (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { ScriptUser } from '#modules/gebeya-core/infrastructure/script-session.js';
import {
  canHoldStockFor,
  parseStockQuantity,
  planCombinationStock,
  stockSlotOf,
  type StockItem,
} from '#modules/marketplace/domain/combination-inventory.js';

/** The item as a stock save needs it (see loadItem). */
interface StockedItem {
  id: string;
  merchantId: string;
  merchant: { branchId: string | null };
  optionGroups: Array<{ id: string; values: Array<{ id: string }> }>;
}

/** /api/inventory — stock levels per location. */
export function inventoryRoute(deps: ScriptDeps) {
  const { prisma, createAuditLog, console, getUserFromSession } = deps;

  /** Merchant users reach only their own items; branch users those of their branch's merchants. */
  function itemScope(user: ScriptUser) {
    if (user.merchantId) return { merchantId: user.merchantId };
    if (user.branchId) return { merchant: { branchId: user.branchId } };
    return undefined;
  }

  function canManageItem(user: ScriptUser, item: StockedItem) {
    if (user.merchantId) return item.merchantId === user.merchantId;
    if (user.branchId) return item.merchant.branchId === user.branchId;
    return true;
  }

  async function loadItem(itemId: string) {
    return prisma.item.findUnique({
      where: { id: itemId },
      select: {
        id: true,
        merchantId: true,
        status: true,
        merchant: { select: { branchId: true } },
        optionGroups: {
          where: { status: 'ACTIVE' },
          select: { id: true, values: { where: { status: 'ACTIVE' }, select: { id: true } } },
        },
      },
    });
  }

  async function loadLocations(ids: unknown[]) {
    const wanted = [...new Set(ids.filter((id): id is string => typeof id === 'string' && !!id))];
    if (!wanted.length) return [];
    return prisma.stockLocation.findMany({
      where: { id: { in: wanted } },
      select: { id: true, name: true, merchantId: true },
    });
  }

  function toStockItem(item: StockedItem): StockItem {
    return {
      merchantId: item.merchantId,
      optionValues: item.optionGroups.flatMap((g) =>
        g.values.map((v) => ({ id: v.id, groupId: g.id })),
      ),
    };
  }

  async function GET(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user) return NextResponse.json({ error: 'Not authorized' }, { status: 403 });

    try {
      const { searchParams } = new URL(req.url);
      const itemId = searchParams.get('itemId');
      const locationId = searchParams.get('locationId');
      const scope = itemScope(user);
      const where: any = {};
      if (itemId) where.itemId = itemId;
      if (locationId) where.stockLocationId = locationId;
      if (scope) where.item = scope;

      const levels = await prisma.inventoryLevel.findMany({
        where,
        include: {
          item: {
            select: {
              id: true,
              name: true,
              merchantId: true,
              merchant: { select: { name: true } },
            },
          },
          stockLocation: true,
        },
        orderBy: { updatedAt: 'desc' },
      });

      const comboWhere: any = {};
      if (itemId) comboWhere.itemId = itemId;
      if (locationId) comboWhere.locationId = locationId;
      if (scope) comboWhere.item = scope;

      const combinationLevels = await prisma.combinationInventoryLevel.findMany({
        where: comboWhere,
        include: { item: { select: { id: true, name: true } }, location: true },
        orderBy: { updatedAt: 'desc' },
      });

      return NextResponse.json({ levels, combinationLevels });
    } catch (error) {
      console.error('Error fetching inventory:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  /**
   * Replaces the item's combination stock with the rows sent. Every row is
   * checked before anything is written, and the write is one transaction, so a
   * bad row leaves the stored stock as it was. Rows still sent are updated in
   * place (their reserved quantity survives); rows not sent are removed.
   */
  async function saveCombinations(user: ScriptUser, item: StockedItem, inputs: unknown[]) {
    const locations = await loadLocations(inputs.map((r: any) => r?.locationId));
    const plan = planCombinationStock(toStockItem(item), locations, inputs);
    if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 400 });

    const { saved, removed } = await prisma.$transaction(async (tx) => {
      const existing = await tx.combinationInventoryLevel.findMany({
        where: { itemId: item.id },
        select: { id: true, locationId: true, combinationKey: true },
      });
      const kept = new Set(plan.rows.map((r) => stockSlotOf(r.locationId, r.combinationKey)));
      const staleIds = existing
        .filter((e) => !kept.has(stockSlotOf(e.locationId, e.combinationKey)))
        .map((e) => e.id);
      if (staleIds.length) {
        await tx.combinationInventoryLevel.deleteMany({ where: { id: { in: staleIds } } });
      }

      const saved = [];
      for (const row of plan.rows) {
        saved.push(
          await tx.combinationInventoryLevel.upsert({
            where: {
              itemId_locationId_combinationKey: {
                itemId: item.id,
                locationId: row.locationId,
                combinationKey: row.combinationKey,
              },
            },
            update: { quantityAvailable: row.quantityAvailable },
            create: {
              itemId: item.id,
              locationId: row.locationId,
              combinationKey: row.combinationKey,
              optionValueIds: JSON.stringify(row.optionValueIds),
              quantityAvailable: row.quantityAvailable,
            },
          }),
        );
      }
      return { saved, removed: staleIds.length };
    });

    await createAuditLog({
      actorId: user.id,
      action: 'BULK_UPSERT_COMBINATION_INVENTORY',
      entity: 'CombinationInventoryLevel',
      details: JSON.stringify({ itemId: item.id, count: saved.length, removed }),
    });
    return NextResponse.json(saved, { status: 201 });
  }

  async function saveCombination(user: ScriptUser, item: StockedItem, body: any) {
    const optionValueIds = Array.isArray(body.optionValueIds)
      ? body.optionValueIds
      : String(body.combinationKey || '').split('|');
    const input = {
      locationId: body.stockLocationId,
      optionValueIds,
      quantityAvailable: body.quantity,
    };
    const plan = planCombinationStock(
      toStockItem(item),
      await loadLocations([body.stockLocationId]),
      [input],
    );
    if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 400 });
    const row = plan.rows[0]!;

    const level = await prisma.combinationInventoryLevel.upsert({
      where: {
        itemId_locationId_combinationKey: {
          itemId: item.id,
          locationId: row.locationId,
          combinationKey: row.combinationKey,
        },
      },
      update: { quantityAvailable: row.quantityAvailable },
      create: {
        itemId: item.id,
        locationId: row.locationId,
        combinationKey: row.combinationKey,
        optionValueIds: JSON.stringify(row.optionValueIds),
        quantityAvailable: row.quantityAvailable,
      },
    });
    await createAuditLog({
      actorId: user.id,
      action: 'UPSERT_COMBINATION_INVENTORY',
      entity: 'CombinationInventoryLevel',
      entityId: level.id,
    });
    return NextResponse.json(level, { status: 201 });
  }

  async function saveItemLevel(user: ScriptUser, item: StockedItem, body: any) {
    const { stockLocationId, quantity } = body;
    if (typeof stockLocationId !== 'string' || !stockLocationId) {
      return NextResponse.json(
        { error: 'itemId and stockLocationId are required' },
        { status: 400 },
      );
    }
    const [location] = await loadLocations([stockLocationId]);
    if (!location) {
      return NextResponse.json({ error: 'Stock location not found' }, { status: 400 });
    }
    if (!canHoldStockFor(item, location)) {
      return NextResponse.json(
        { error: `${location.name} belongs to another merchant` },
        { status: 400 },
      );
    }
    const parsed = parseStockQuantity(quantity);
    if (parsed === null) {
      return NextResponse.json(
        { error: 'Quantity must be a whole number of 0 or more' },
        { status: 400 },
      );
    }

    const level = await prisma.inventoryLevel.upsert({
      where: { itemId_stockLocationId: { itemId: item.id, stockLocationId } },
      update: { quantity: parsed },
      create: { itemId: item.id, stockLocationId, quantity: parsed },
    });

    await createAuditLog({
      actorId: user.id,
      action: 'UPSERT_INVENTORY',
      entity: 'InventoryLevel',
      entityId: level.id,
      details: JSON.stringify({ itemId: item.id, stockLocationId, quantity: parsed }),
    });
    return NextResponse.json(level, { status: 201 });
  }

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

      const item = await loadItem(body.itemId);
      // A DELETED item survives only to keep past orders readable.
      if (!item || item.status === 'DELETED') {
        return NextResponse.json({ error: 'Item not found' }, { status: 404 });
      }
      if (!canManageItem(user, item)) {
        return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
      }

      if (Array.isArray(body.bulkCombinations)) {
        return await saveCombinations(user, item, body.bulkCombinations);
      }
      if (body.combinationKey || Array.isArray(body.optionValueIds)) {
        return await saveCombination(user, item, body);
      }
      return await saveItemLevel(user, item, body);
    } catch (error) {
      console.error('Error updating inventory:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET, POST };
}

export type InventoryRoute = ReturnType<typeof inventoryRoute>;
