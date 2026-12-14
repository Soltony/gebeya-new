import type { Prisma } from '#generated/prisma/client.js';
import { after } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  allocateStock,
  availableOf,
  crossedLowStock,
  describeCombination,
  resolveCombination,
  type StockGroup,
} from '#modules/marketplace/domain/combination-inventory.js';

/**
 * Stock of tracked items (Item.trackInventory) and the order lifecycle:
 *
 *   order placed     RESERVE   reserved += n   (refused when not enough is available)
 *   order cancelled  RELEASE   reserved -= n
 *   order delivered  COMMIT    on hand -= n, reserved -= n
 *
 * Each change goes through updateLevel, a compare-and-set on the quantities it
 * read, so two orders for the last unit cannot both get it. Every change is
 * recorded in StockMovement inside the caller's transaction.
 */

type Db = Prisma.TransactionClient;

export class OutOfStockError extends Error {}

/** A stock count the request asked for but that cannot be applied. */
export class StockCountError extends Error {}

export type StockMovementType = 'ADJUST' | 'RESERVE' | 'RELEASE' | 'COMMIT' | 'REMOVE';

/** A combination at a location whose available stock has just fallen to the item's threshold. */
export interface LowStockHit {
  merchantId: string;
  itemName: string;
  label: string;
  locationName: string;
  available: number;
}

type GroupRow = {
  id: string;
  name: string;
  status?: string;
  values: Array<{ id: string; label: string; status?: string }>;
};

/** Active attributes and values, as rows from the database come (status omitted when filtered already). */
export function toStockGroups(groups: ReadonlyArray<GroupRow>): StockGroup[] {
  const active = (s?: string) => s === undefined || s === 'ACTIVE';
  return groups
    .filter((g) => active(g.status))
    .map((g) => ({
      id: g.id,
      name: g.name,
      values: g.values.filter((v) => active(v.status)).map((v) => ({ id: v.id, label: v.label })),
    }));
}

/** Every value an item's attributes have had, archived ones included, for labelling stored ids. */
export function valueLabels(groups: ReadonlyArray<GroupRow>) {
  const labels = new Map<string, { groupName: string; label: string }>();
  for (const g of groups)
    for (const v of g.values) labels.set(v.id, { groupName: g.name, label: v.label });
  return labels;
}

export function idsOfKey(combinationKey: string): string[] {
  return combinationKey ? combinationKey.split('|') : [];
}

export function outOfStockMessage(itemName: string, label: string, available: number) {
  const what = label ? `${itemName} (${label})` : itemName;
  return available > 0 ? `Only ${available} of ${what} left in stock.` : `${what} is out of stock.`;
}

/** Attributes in display order, for the queries below. */
const activeGroupsSelect = {
  where: { status: 'ACTIVE' },
  orderBy: { createdAt: 'asc' },
  select: {
    id: true,
    name: true,
    values: {
      where: { status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, label: true },
    },
  },
} satisfies Prisma.Item$optionGroupsArgs;

type LevelQuantities = { quantityOnHand: number; reservedQuantity: number };
type LevelRow = LevelQuantities & { id: string; combinationKey: string };

type LevelUpdate =
  | { status: 'missing' }
  | { status: 'refused'; level: LevelRow }
  | { status: 'done'; before: LevelRow; after: LevelQuantities };

export function stockScript(deps: ScriptDeps) {
  const { prisma, sendSms, console } = deps;

  /**
   * Applies `next` to one level as a compare-and-set on the quantities read,
   * re-reading when another writer got in between. `next` returns null to
   * refuse the change.
   */
  async function updateLevel(
    db: Db,
    levelId: string,
    next: (level: LevelRow) => LevelQuantities | null,
  ): Promise<LevelUpdate> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const level = await db.combinationInventoryLevel.findUnique({
        where: { id: levelId },
        select: { id: true, combinationKey: true, quantityOnHand: true, reservedQuantity: true },
      });
      if (!level) return { status: 'missing' };
      const after = next(level);
      if (!after) return { status: 'refused', level };
      const { count } = await db.combinationInventoryLevel.updateMany({
        where: {
          id: levelId,
          quantityOnHand: level.quantityOnHand,
          reservedQuantity: level.reservedQuantity,
        },
        data: after,
      });
      if (count === 1) return { status: 'done', before: level, after };
    }
    throw new Error(`Stock level ${levelId} kept changing while being updated`);
  }

  function recordMovement(
    db: Db,
    movement: {
      itemId: string;
      locationId: string;
      locationName: string;
      combinationKey: string;
      combinationLabel: string;
      type: StockMovementType;
      before: LevelQuantities;
      after: LevelQuantities;
      reason?: string | null;
      orderId?: string | null;
      actorId?: string | null;
    },
  ) {
    const { before, after, ...rest } = movement;
    return db.stockMovement.create({
      data: {
        ...rest,
        combinationLabel: rest.combinationLabel.slice(0, 500),
        reason: rest.reason?.slice(0, 500) ?? null,
        onHandChange: after.quantityOnHand - before.quantityOnHand,
        reservedChange: after.reservedQuantity - before.reservedQuantity,
        onHandAfter: after.quantityOnHand,
        reservedAfter: after.reservedQuantity,
      },
    });
  }

  /**
   * Sets the count on hand of a combination at a location (creating the row
   * on first count). Refused below what open orders have reserved there.
   * Returns whether anything changed.
   */
  async function setOnHand(
    db: Db,
    target: {
      itemId: string;
      locationId: string;
      locationName: string;
      combinationKey: string;
      optionValueIds: string[];
      label: string;
      quantityOnHand: number;
    },
    meta: { reason: string; actorId: string },
  ): Promise<boolean> {
    const where = target.label ? `${target.label} at ${target.locationName}` : target.locationName;
    const existing = await db.combinationInventoryLevel.findUnique({
      where: {
        itemId_locationId_combinationKey: {
          itemId: target.itemId,
          locationId: target.locationId,
          combinationKey: target.combinationKey,
        },
      },
      select: { id: true },
    });

    if (!existing) {
      if (target.quantityOnHand === 0) return false;
      await db.combinationInventoryLevel.create({
        data: {
          itemId: target.itemId,
          locationId: target.locationId,
          combinationKey: target.combinationKey,
          optionValueIds: JSON.stringify(target.optionValueIds),
          quantityOnHand: target.quantityOnHand,
        },
      });
      await recordMovement(db, {
        ...movementPlace(target),
        type: 'ADJUST',
        before: { quantityOnHand: 0, reservedQuantity: 0 },
        after: { quantityOnHand: target.quantityOnHand, reservedQuantity: 0 },
        ...meta,
      });
      return true;
    }

    const result = await updateLevel(db, existing.id, (level) =>
      target.quantityOnHand < level.reservedQuantity
        ? null
        : { quantityOnHand: target.quantityOnHand, reservedQuantity: level.reservedQuantity },
    );
    if (result.status === 'refused') {
      throw new StockCountError(
        `${where}: ${result.level.reservedQuantity} are reserved for open orders, so on hand cannot be less.`,
      );
    }
    if (result.status === 'missing') {
      throw new StockCountError(`${where} was just removed. Reload the page.`);
    }
    if (result.after.quantityOnHand === result.before.quantityOnHand) return false;
    await recordMovement(db, {
      ...movementPlace(target),
      type: 'ADJUST',
      before: result.before,
      after: result.after,
      ...meta,
    });
    return true;
  }

  function movementPlace(target: {
    itemId: string;
    locationId: string;
    locationName: string;
    combinationKey: string;
    label: string;
  }) {
    return {
      itemId: target.itemId,
      locationId: target.locationId,
      locationName: target.locationName,
      combinationKey: target.combinationKey,
      combinationLabel: target.label,
    };
  }

  /** Deletes a level nothing is reserved on; its count goes to the history as REMOVE. */
  async function removeLevel(
    db: Db,
    level: {
      id: string;
      itemId: string;
      locationId: string;
      locationName: string;
      combinationKey: string;
      label: string;
    },
    meta: { reason: string; actorId: string },
  ) {
    const where = level.label ? `${level.label} at ${level.locationName}` : level.locationName;
    const current = await db.combinationInventoryLevel.findUnique({
      where: { id: level.id },
      select: { quantityOnHand: true, reservedQuantity: true },
    });
    if (!current) return;
    if (current.reservedQuantity > 0) {
      throw new StockCountError(
        `${where}: ${current.reservedQuantity} are reserved for open orders, so it cannot be removed yet.`,
      );
    }
    const { count } = await db.combinationInventoryLevel.deleteMany({
      where: { id: level.id, reservedQuantity: 0, quantityOnHand: current.quantityOnHand },
    });
    if (count === 0) throw new StockCountError(`${where} changed meanwhile. Reload the page.`);
    await recordMovement(db, {
      ...movementPlace(level),
      type: 'REMOVE',
      before: current,
      after: { quantityOnHand: 0, reservedQuantity: 0 },
      ...meta,
    });
  }

  type StockLine = {
    itemId: string;
    quantity: number;
    optionSelections: Array<{ optionValueId: string }>;
    item: { name: string; trackInventory: boolean; optionGroups: GroupRow[] };
  };

  /**
   * Whether the tracked lines of an order could be supplied now. Not binding
   * (reserveOrderStock decides); it lets an order be refused before anything
   * else, such as a loan application, is created. Returns the problem or null.
   */
  async function checkOrderStock(lines: ReadonlyArray<StockLine>): Promise<string | null> {
    const needed = new Map<
      string,
      { itemId: string; key: string; label: string; name: string; quantity: number }
    >();
    for (const line of lines) {
      if (!line.item.trackInventory) continue;
      const combination = resolveCombination(
        toStockGroups(line.item.optionGroups),
        line.optionSelections.map((s) => s.optionValueId),
      );
      if (!combination.ok) return `${line.item.name}: ${combination.error}`;
      const slot = `${line.itemId}#${combination.key}`;
      const need = needed.get(slot) ?? {
        itemId: line.itemId,
        key: combination.key,
        label: combination.label,
        name: line.item.name,
        quantity: 0,
      };
      need.quantity += line.quantity;
      needed.set(slot, need);
    }

    for (const need of needed.values()) {
      const levels = await prisma.combinationInventoryLevel.findMany({
        where: { itemId: need.itemId, combinationKey: need.key, location: { status: 'ACTIVE' } },
        select: { quantityOnHand: true, reservedQuantity: true },
      });
      const available = levels.reduce((sum, l) => sum + availableOf(l), 0);
      if (available < need.quantity) return outOfStockMessage(need.name, need.label, available);
    }
    return null;
  }

  /**
   * Reserves stock for the order's tracked lines that hold none yet, from
   * active locations. Throws OutOfStockError, so the caller's transaction
   * rolls back, when a line cannot be supplied in full.
   */
  async function reserveOrderStock(
    db: Db,
    orderId: string,
    actorId: string | null = null,
  ): Promise<LowStockHit[]> {
    // The order's lines through the OrderItem.orderId index, which holds each
    // line's id, then by id. Filtering OrderItem on orderId and stockTracked
    // lets SQL Server scan the whole table while it is small; inside an order's
    // placement that scan waits on the lines of another order being placed at
    // the same moment, which waits on this one: a deadlock.
    const ids = await db.orderItem.findMany({ where: { orderId }, select: { id: true } });
    if (ids.length === 0) return [];
    const lines = await db.orderItem.findMany({
      where: { id: { in: ids.map((line) => line.id) }, stockTracked: true },
      select: {
        id: true,
        itemId: true,
        quantity: true,
        item: {
          select: {
            name: true,
            merchantId: true,
            lowStockThreshold: true,
            optionGroups: activeGroupsSelect,
          },
        },
        optionSelections: { select: { optionValueId: true } },
        stockAllocations: {
          where: { status: { in: ['RESERVED', 'COMMITTED'] } },
          select: { id: true },
        },
      },
    });

    const hits: LowStockHit[] = [];
    for (const line of lines) {
      if (line.stockAllocations.length) continue;
      const combination = resolveCombination(
        toStockGroups(line.item.optionGroups),
        line.optionSelections.map((s) => s.optionValueId),
      );
      if (!combination.ok) throw new OutOfStockError(`${line.item.name}: ${combination.error}`);

      const levels = await db.combinationInventoryLevel.findMany({
        where: {
          itemId: line.itemId,
          combinationKey: combination.key,
          location: { status: 'ACTIVE' },
        },
        select: {
          id: true,
          quantityOnHand: true,
          reservedQuantity: true,
          location: { select: { id: true, name: true } },
        },
        orderBy: { id: 'asc' },
      });
      const totalAvailable = levels.reduce((sum, l) => sum + availableOf(l), 0);
      const plan = allocateStock(
        levels.map((l) => ({ id: l.id, available: availableOf(l) })),
        line.quantity,
      );
      if (!plan) {
        throw new OutOfStockError(
          outOfStockMessage(line.item.name, combination.label, totalAvailable),
        );
      }

      for (const part of plan) {
        const result = await updateLevel(db, part.id, (level) =>
          level.quantityOnHand - level.reservedQuantity >= part.quantity
            ? {
                quantityOnHand: level.quantityOnHand,
                reservedQuantity: level.reservedQuantity + part.quantity,
              }
            : null,
        );
        if (result.status !== 'done') {
          throw new OutOfStockError(outOfStockMessage(line.item.name, combination.label, 0));
        }
        const { location } = levels.find((l) => l.id === part.id)!;
        await db.orderItemStockAllocation.create({
          data: {
            orderItemId: line.id,
            stockLevelId: part.id,
            locationId: location.id,
            locationName: location.name,
            combinationLabel: combination.label,
            quantity: part.quantity,
          },
        });
        await recordMovement(db, {
          itemId: line.itemId,
          locationId: location.id,
          locationName: location.name,
          combinationKey: combination.key,
          combinationLabel: combination.label,
          type: 'RESERVE',
          before: result.before,
          after: result.after,
          orderId,
          actorId,
        });

        const before = availableOf(result.before);
        const after = availableOf(result.after);
        if (crossedLowStock(line.item.lowStockThreshold, before, after)) {
          hits.push({
            merchantId: line.item.merchantId,
            itemName: line.item.name,
            label: combination.label,
            locationName: location.name,
            available: after,
          });
        }
      }
    }
    return hits;
  }

  /** Moves the order's RESERVED allocations to `to` and takes them off their levels. */
  async function settleAllocations(
    db: Db,
    orderId: string,
    to: 'RELEASED' | 'COMMITTED',
    meta: { reason: string; actorId: string | null },
  ) {
    const allocations = await db.orderItemStockAllocation.findMany({
      where: { status: 'RESERVED', orderItem: { orderId } },
      select: {
        id: true,
        stockLevelId: true,
        locationId: true,
        locationName: true,
        combinationLabel: true,
        quantity: true,
        orderItem: { select: { itemId: true } },
      },
    });

    for (const allocation of allocations) {
      // Claimed first, so a concurrent cancel and delivery cannot both settle it.
      const claim = await db.orderItemStockAllocation.updateMany({
        where: { id: allocation.id, status: 'RESERVED' },
        data: { status: to },
      });
      if (claim.count === 0) continue;

      const q = allocation.quantity;
      const result = await updateLevel(db, allocation.stockLevelId, (level) => ({
        quantityOnHand:
          to === 'COMMITTED' ? Math.max(0, level.quantityOnHand - q) : level.quantityOnHand,
        reservedQuantity: Math.max(0, level.reservedQuantity - q),
      }));
      // A level removed with its location has nothing left to settle.
      if (result.status !== 'done') continue;

      await recordMovement(db, {
        itemId: allocation.orderItem.itemId,
        locationId: allocation.locationId,
        locationName: allocation.locationName,
        combinationKey: result.before.combinationKey,
        combinationLabel: allocation.combinationLabel,
        type: to === 'COMMITTED' ? 'COMMIT' : 'RELEASE',
        before: result.before,
        after: result.after,
        orderId,
        ...meta,
      });
    }
  }

  /** The order was cancelled: its reserved stock is available again. */
  function releaseOrderStock(db: Db, orderId: string, actorId: string | null = null) {
    return settleAllocations(db, orderId, 'RELEASED', { reason: 'Order cancelled', actorId });
  }

  /** The order was delivered: its reserved units leave stock. */
  function commitOrderStock(db: Db, orderId: string, actorId: string | null = null) {
    return settleAllocations(db, orderId, 'COMMITTED', { reason: 'Order delivered', actorId });
  }

  /**
   * Brings the order's stock in line with a new status, for status changes
   * that can go anywhere (staff). Cancelled releases; any other status first
   * re-reserves lines that hold nothing (an order reopened after cancelling),
   * and delivered then commits. A delivered order's units have left stock, so
   * moving it back to an open status does not return them.
   */
  async function syncOrderStock(
    db: Db,
    orderId: string,
    status: string,
    actorId: string | null = null,
  ): Promise<LowStockHit[]> {
    if (status === 'CANCELLED') {
      await releaseOrderStock(db, orderId, actorId);
      return [];
    }
    const hits = await reserveOrderStock(db, orderId, actorId);
    if (status === 'DELIVERED') await commitOrderStock(db, orderId, actorId);
    return hits;
  }

  /** Texts each merchant's contact about combinations that just ran low. Best effort. */
  async function notifyLowStock(hits: ReadonlyArray<LowStockHit>) {
    const byMerchant = new Map<string, LowStockHit[]>();
    for (const hit of hits)
      byMerchant.set(hit.merchantId, [...(byMerchant.get(hit.merchantId) ?? []), hit]);

    for (const [merchantId, merchantHits] of byMerchant) {
      const merchant = await prisma.merchant.findUnique({
        where: { id: merchantId },
        select: { contactPersonPhone: true },
      });
      const phone = merchant?.contactPersonPhone?.trim();
      if (!phone) continue;
      const lines = merchantHits
        .slice(0, 3)
        .map(
          (h) =>
            `${h.itemName}${h.label ? ` (${h.label})` : ''} at ${h.locationName}: ${h.available} left`,
        );
      if (merchantHits.length > 3) lines.push(`and ${merchantHits.length - 3} more`);
      const result = await sendSms(phone, `Low stock:\n${lines.join('\n')}`, {
        purpose: 'LOW_STOCK',
        merchantId,
      });
      if (!result.ok) console.warn('[stock] low-stock SMS not sent', { merchantId });
    }
  }

  /** Sends the alerts once the response is on its way (call after the transaction committed). */
  function notifyLowStockLater(hits: ReadonlyArray<LowStockHit>) {
    if (hits.length) after(() => notifyLowStock(hits));
  }

  /**
   * Available units per combination key of the tracked items given, counting
   * active locations and current combinations only. Untracked items are absent.
   */
  async function availabilityFor(itemIds: string[]) {
    const result = new Map<string, Record<string, number>>();
    if (!itemIds.length) return result;
    const items = await prisma.item.findMany({
      where: { id: { in: itemIds }, trackInventory: true },
      select: {
        id: true,
        optionGroups: activeGroupsSelect,
        combinationInventoryLevels: {
          where: { location: { status: 'ACTIVE' } },
          select: { combinationKey: true, quantityOnHand: true, reservedQuantity: true },
        },
      },
    });
    for (const item of items) {
      const groups = toStockGroups(item.optionGroups);
      const byKey: Record<string, number> = {};
      for (const level of item.combinationInventoryLevels) {
        if (!resolveCombination(groups, idsOfKey(level.combinationKey)).ok) continue;
        byKey[level.combinationKey] = (byKey[level.combinationKey] ?? 0) + availableOf(level);
      }
      result.set(item.id, byKey);
    }
    return result;
  }

  /**
   * Stock rows with what a screen needs to show them: names, the combination
   * label, whether the combination still exists, and whether it is low.
   */
  async function listStockLevels(where: Prisma.CombinationInventoryLevelWhereInput) {
    const levels = await prisma.combinationInventoryLevel.findMany({
      where: { ...where, item: { ...(where.item as object), status: { not: 'DELETED' } } },
      select: {
        id: true,
        itemId: true,
        locationId: true,
        combinationKey: true,
        quantityOnHand: true,
        reservedQuantity: true,
        updatedAt: true,
        item: {
          select: {
            name: true,
            merchantId: true,
            trackInventory: true,
            lowStockThreshold: true,
            merchant: { select: { name: true } },
          },
        },
        location: { select: { name: true, status: true } },
      },
      orderBy: [{ item: { name: 'asc' } }, { location: { name: 'asc' } }],
    });

    const itemIds = [...new Set(levels.map((l) => l.itemId))];
    const groupRows = itemIds.length
      ? await prisma.itemOptionGroup.findMany({
          where: { itemId: { in: itemIds } },
          orderBy: { createdAt: 'asc' },
          select: {
            itemId: true,
            id: true,
            name: true,
            status: true,
            values: {
              orderBy: { createdAt: 'asc' },
              select: { id: true, label: true, status: true },
            },
          },
        })
      : [];
    const groupsByItem = new Map<string, GroupRow[]>();
    for (const g of groupRows)
      groupsByItem.set(g.itemId, [...(groupsByItem.get(g.itemId) ?? []), g]);

    return levels.map((level) => {
      const groups = groupsByItem.get(level.itemId) ?? [];
      const ids = idsOfKey(level.combinationKey);
      const combination = resolveCombination(toStockGroups(groups), ids);
      const available = availableOf(level);
      const threshold = level.item.lowStockThreshold;
      return {
        id: level.id,
        itemId: level.itemId,
        itemName: level.item.name,
        merchantId: level.item.merchantId,
        merchantName: level.item.merchant.name,
        trackInventory: level.item.trackInventory,
        lowStockThreshold: threshold,
        locationId: level.locationId,
        locationName: level.location.name,
        locationStatus: level.location.status,
        combinationKey: level.combinationKey,
        optionValueIds: ids,
        label: combination.ok ? combination.label : describeCombination(valueLabels(groups), ids),
        /** The attribute values, in attribute order, for screens that show one column each. */
        parts: groups.flatMap((g) =>
          g.values.filter((v) => ids.includes(v.id)).map((v) => ({ name: g.name, value: v.label })),
        ),
        /** The combination no longer exists (an attribute value was removed or added). */
        outdated: !combination.ok,
        quantityOnHand: level.quantityOnHand,
        reservedQuantity: level.reservedQuantity,
        available,
        low: combination.ok && threshold !== null && available <= threshold,
        updatedAt: level.updatedAt,
      };
    });
  }

  return {
    setOnHand,
    removeLevel,
    checkOrderStock,
    reserveOrderStock,
    releaseOrderStock,
    commitOrderStock,
    syncOrderStock,
    notifyLowStock,
    notifyLowStockLater,
    availabilityFor,
    listStockLevels,
  };
}

export type StockScript = ReturnType<typeof stockScript>;
