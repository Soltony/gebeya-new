/* Replaces gebeya/src/app/api/merchants/discount-rules/route.ts: bank and merchant discounts (see domain/discount-engine.ts). */
import { format } from 'date-fns';
import { Prisma } from '#generated/prisma/client.js';
import {
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { ScriptUser } from '#modules/gebeya-core/infrastructure/script-session.js';
import {
  discountScope,
  discountState,
  parseDiscountInput,
  toDiscountRule,
  type DiscountInput,
  type DiscountScope,
} from '#modules/marketplace/domain/discount-rules.js';
import { DISCOUNT_PRICING_SELECT } from '#modules/marketplace/infrastructure/scripts/discounts.script.js';

type Action = 'create' | 'update' | 'delete';

/** The change type merchant users and the Merchants approvals screen know discount changes by. */
const ENTITY_TYPE = 'MerchantDiscountRule';

const RULE_SELECT = {
  ...DISCOUNT_PRICING_SELECT,
  createdAt: true,
  updatedAt: true,
  merchant: { select: { id: true, name: true, branchId: true } },
} as const;

type RuleRow = Prisma.DiscountRuleGetPayload<{ select: typeof RULE_SELECT }>;

/** Names of the ids a change refers to, so the checker reads names rather than ids. */
type Labels = {
  owner: string;
  merchants: Record<string, string>;
  categories: Record<string, string>;
  items: Record<string, string>;
};

const localDay = (date: Date | null) => (date ? format(date, 'yyyy-MM-dd') : null);

/**
 * /api/merchants/discount-rules — bank and merchant discounts. Every change is
 * submitted for approval (Merchants approvals), as before.
 *
 * Who manages what:
 *  - Bank discounts: bank staff (users without a merchant) holding the
 *    Discounts flag of the action.
 *  - Merchant discounts: the merchant's own users, or staff acting for it
 *    (branch staff: merchants of their branch), holding the Merchants flag.
 *
 * Merchant users read their merchant's discounts and the bank discounts that
 * reach it; branch staff the discounts of their branch's merchants and the
 * bank's; other staff everything.
 */
export function discountRulesRoute(deps: ScriptDeps) {
  const { prisma, createAuditLog, console, getUserFromSession } = deps;

  function canManage(
    user: ScriptUser,
    scope: DiscountScope,
    action: Action,
    merchant?: { id: string; branchId: string | null } | null,
  ): boolean {
    if (scope === 'BANK') return !user.merchantId && !!user.permissions?.['discounts']?.[action];
    if (!merchant || !user.permissions?.['merchants']?.[action]) return false;
    if (user.merchantId) return merchant.id === user.merchantId;
    if (user.branchId) return merchant.branchId === user.branchId;
    return true;
  }

  function visibleRulesWhere(user: ScriptUser): Prisma.DiscountRuleWhereInput {
    if (user.merchantId) return { OR: [{ merchantId: user.merchantId }, { merchantId: null }] };
    if (user.branchId)
      return { OR: [{ merchant: { branchId: user.branchId } }, { merchantId: null }] };
    return {};
  }

  /**
   * Discounted orders (cancelled ones left out) the caller may see: a merchant
   * user its merchant's only, so a bank discount's figures never show other
   * merchants' sales.
   */
  const discountedOrders = (merchantId: string | null) => Prisma.sql`
    FROM [dbo].[OrderItemDiscount] [d]
    JOIN [dbo].[OrderItem] [oi] ON [oi].[id] = [d].[orderItemId]
    JOIN [dbo].[Order] [o] ON [o].[id] = [oi].[orderId]
    WHERE [o].[status] <> 'CANCELLED'
      ${merchantId ? Prisma.sql`AND [o].[merchantId] = ${merchantId}` : Prisma.empty}`;

  const toUsage = (row: { orders: number; amount: number | null } | undefined) => ({
    orders: Number(row?.orders ?? 0),
    amount: Math.round(Number(row?.amount ?? 0) * 100) / 100,
  });

  /** Per rule: the orders it was applied to and what it took off them. */
  async function usageOf(ruleIds: string[], merchantId: string | null) {
    const usage = new Map<string, { orders: number; amount: number }>();
    // SQL Server takes at most 2,100 parameters per query.
    for (let i = 0; i < ruleIds.length; i += 1000) {
      const rows = await prisma.$queryRaw<
        Array<{ discountRuleId: string; orders: number; amount: number | null }>
      >(Prisma.sql`
        SELECT [d].[discountRuleId], COUNT(DISTINCT [oi].[orderId]) AS [orders], SUM([d].[amount]) AS [amount]
        ${discountedOrders(merchantId)}
          AND [d].[discountRuleId] IN (${Prisma.join(ruleIds.slice(i, i + 1000))})
        GROUP BY [d].[discountRuleId]`);
      for (const row of rows) usage.set(row.discountRuleId, toUsage(row));
    }
    return usage;
  }

  /** All discounted orders and what discounts took off them, removed rules included. */
  async function usageTotals(merchantId: string | null) {
    const [row] = await prisma.$queryRaw<Array<{ orders: number; amount: number | null }>>(
      Prisma.sql`SELECT COUNT(DISTINCT [oi].[orderId]) AS [orders], SUM([d].[amount]) AS [amount]
        ${discountedOrders(merchantId)}`,
    );
    return toUsage(row);
  }

  /** The rule as the form edits it and as approvals show it. */
  function snapshot(row: RuleRow) {
    const rule = toDiscountRule(row);
    return {
      name: rule.name,
      type: rule.type,
      value: rule.value,
      merchantId: rule.merchantId,
      merchantIds: rule.merchantIds,
      categoryIds: rule.categoryIds,
      itemIds: rule.itemIds,
      minQuantity: rule.minQuantity,
      minAmount: rule.minAmount,
      maxDiscountAmount: rule.maxDiscountAmount,
      stackable: rule.stackable,
      tierBasis: rule.tierBasis,
      tiers: rule.tiers ? rule.tiers.map((t) => ({ ...t })) : null,
      startDate: localDay(rule.startDate),
      endDate: localDay(rule.endDate),
      status: rule.status,
    };
  }

  async function labelsFor(
    owner: string,
    ids: {
      merchantIds?: readonly string[] | null;
      categoryIds?: readonly string[] | null;
      itemIds?: readonly string[] | null;
    }[],
  ): Promise<Labels> {
    const merchantIds = [...new Set(ids.flatMap((s) => s.merchantIds ?? []))];
    const categoryIds = [...new Set(ids.flatMap((s) => s.categoryIds ?? []))];
    const itemIds = [...new Set(ids.flatMap((s) => s.itemIds ?? []))];
    const [merchants, categories, items] = await Promise.all([
      merchantIds.length
        ? prisma.merchant.findMany({
            where: { id: { in: merchantIds } },
            select: { id: true, name: true },
          })
        : [],
      categoryIds.length
        ? prisma.productCategory.findMany({
            where: { id: { in: categoryIds } },
            select: { id: true, name: true },
          })
        : [],
      itemIds.length
        ? prisma.item.findMany({ where: { id: { in: itemIds } }, select: { id: true, name: true } })
        : [],
    ]);
    const byId = (rows: Array<{ id: string; name: string }>) =>
      Object.fromEntries(rows.map((r) => [r.id, r.name]));
    return { owner, merchants: byId(merchants), categories: byId(categories), items: byId(items) };
  }

  /**
   * Checks the ids of a submitted rule against the database. Merchant rules
   * cover their own items only; a bank rule listing merchants covers items of
   * those merchants only. Returns an error message, or null.
   */
  async function checkTargets(
    input: DiscountInput,
    ownerId: string | null,
  ): Promise<string | null> {
    if (input.merchantIds) {
      const found = await prisma.merchant.count({ where: { id: { in: input.merchantIds } } });
      if (found !== input.merchantIds.length)
        return 'Some of the selected merchants no longer exist.';
    }
    if (input.categoryIds) {
      const found = await prisma.productCategory.count({
        where: { id: { in: input.categoryIds } },
      });
      if (found !== input.categoryIds.length)
        return 'Some of the selected categories no longer exist.';
    }
    if (input.itemIds) {
      const items = await prisma.item.findMany({
        where: { id: { in: input.itemIds }, status: { not: 'DELETED' } },
        select: { name: true, merchantId: true },
      });
      if (items.length !== input.itemIds.length)
        return 'Some of the selected items no longer exist.';
      const allowed = ownerId ? [ownerId] : input.merchantIds;
      const outside = allowed
        ? items.find((item) => !allowed.includes(item.merchantId))
        : undefined;
      if (outside) {
        return ownerId
          ? `${outside.name} is not one of this merchant's items.`
          : `${outside.name} is not sold by the selected merchants.`;
      }
    }
    return null;
  }

  /** The submitted owner: merchant users always their merchant; staff choose. */
  async function ownerOf(user: ScriptUser, body: Record<string, unknown>) {
    const merchantId = user.merchantId
      ? user.merchantId
      : body['scope'] === 'BANK'
        ? null
        : typeof body['merchantId'] === 'string' && body['merchantId']
          ? body['merchantId']
          : undefined;
    if (merchantId === undefined)
      return { error: 'Choose who offers the discount: the bank or a merchant.' };
    if (merchantId === null) return { scope: 'BANK' as const, merchant: null };
    const merchant = await prisma.merchant.findUnique({
      where: { id: merchantId },
      select: { id: true, name: true, branchId: true },
    });
    if (!merchant) return { error: 'Merchant not found.' };
    return { scope: 'MERCHANT' as const, merchant };
  }

  function toStored(input: DiscountInput, merchantId: string | null) {
    return {
      name: input.name,
      type: input.type,
      value: input.value,
      merchantId,
      merchantIds: merchantId ? null : input.merchantIds,
      categoryIds: input.categoryIds,
      itemIds: input.itemIds,
      minQuantity: input.minQuantity,
      minAmount: input.minAmount,
      maxDiscountAmount: input.maxDiscountAmount,
      stackable: input.stackable,
      tierBasis: input.tierBasis,
      tiers: input.tiers,
      startDate: input.startDate,
      endDate: input.endDate,
      status: input.status,
    };
  }

  async function pendingFor(ruleId: string) {
    return prisma.pendingChange.findFirst({
      where: { entityType: ENTITY_TYPE, entityId: ruleId, status: 'PENDING' },
      select: { id: true },
    });
  }

  async function GET() {
    const user = await getUserFromSession();
    // The Discounts page: the Merchants flag (merchant discounts) or the Discounts flag (bank's).
    if (
      !user ||
      !(user.permissions?.['merchants']?.read || user.permissions?.['discounts']?.read)
    ) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const now = new Date();
      const rows = (
        await prisma.discountRule.findMany({
          where: visibleRulesWhere(user),
          select: RULE_SELECT,
          orderBy: { createdAt: 'desc' },
        })
      ).filter((row) => {
        // A merchant user sees the bank discounts that reach its merchant.
        if (!user.merchantId || row.merchantId) return true;
        const reach = toDiscountRule(row).merchantIds;
        return !reach || reach.includes(user.merchantId);
      });

      const ruleIds = rows.map((r) => r.id);
      const [usage, totals, pending, merchants, categories, items] = await Promise.all([
        usageOf(ruleIds, user.merchantId),
        usageTotals(user.merchantId),
        ruleIds.length
          ? prisma.pendingChange.findMany({
              where: { entityType: ENTITY_TYPE, status: 'PENDING', entityId: { in: ruleIds } },
              select: { entityId: true, changeType: true },
            })
          : [],
        prisma.merchant.findMany({
          where: user.merchantId ? { id: user.merchantId } : { status: { not: 'DELETED' } },
          select: { id: true, name: true, branchId: true, status: true },
          orderBy: { name: 'asc' },
        }),
        prisma.productCategory.findMany({
          where: { status: 'ACTIVE' },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
        prisma.item.findMany({
          where: {
            status: { not: 'DELETED' },
            ...(user.merchantId ? { merchantId: user.merchantId } : {}),
          },
          select: { id: true, name: true, merchantId: true, categoryId: true, price: true },
          orderBy: { name: 'asc' },
        }),
      ]);
      const pendingByRule = new Map(pending.map((p) => [p.entityId, p.changeType]));

      const rules = rows.map((row) => {
        const scope = discountScope(row);
        const merchant = row.merchant;
        return {
          id: row.id,
          scope,
          ...snapshot(row),
          merchant: merchant ? { id: merchant.id, name: merchant.name } : null,
          state: discountState(toDiscountRule(row), now),
          /** Rules of the original application's Buy X get Y type are never applied. */
          supported: ['PERCENTAGE', 'FIXED', 'FIXED_ORDER'].includes(toDiscountRule(row).type),
          usage: usage.get(row.id) ?? { orders: 0, amount: 0 },
          pendingChange: pendingByRule.get(row.id) ?? null,
          canEdit: canManage(user, scope, 'update', merchant),
          canDelete: canManage(user, scope, 'delete', merchant),
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        };
      });

      return NextResponse.json({
        rules,
        /** Discounted orders and the amount taken off them (a merchant user: its own orders). */
        usage: totals,
        options: {
          merchants: merchants.map((m) => ({
            id: m.id,
            name: m.name,
            status: m.status,
            // Staff may create merchant discounts for these.
            manageable: canManage(user, 'MERCHANT', 'create', m),
          })),
          categories,
          items,
        },
        access: {
          merchantId: user.merchantId,
          canCreateBank: canManage(user, 'BANK', 'create'),
          canCreateMerchant: merchants.some((m) => canManage(user, 'MERCHANT', 'create', m)),
        },
      });
    } catch (error) {
      console.error('Error fetching discount rules:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  async function POST(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user) return NextResponse.json({ error: 'Not authorized' }, { status: 403 });

    try {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const owner = await ownerOf(user, body);
      if ('error' in owner) return NextResponse.json({ error: owner.error }, { status: 400 });
      if (!canManage(user, owner.scope, 'create', owner.merchant)) {
        return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
      }

      const parsed = parseDiscountInput(body, owner.scope);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      const ownerId = owner.merchant?.id ?? null;
      const targetError = await checkTargets(parsed.value, ownerId);
      if (targetError) return NextResponse.json({ error: targetError }, { status: 400 });

      const created = toStored(parsed.value, ownerId);
      const pending = await prisma.pendingChange.create({
        data: {
          entityType: ENTITY_TYPE,
          changeType: 'CREATE',
          payload: JSON.stringify({
            created,
            labels: await labelsFor(owner.merchant?.name ?? 'Bank', [created]),
          }),
          createdById: user.id,
        },
      });

      await createAuditLog({
        actorId: user.id,
        action: 'CREATE_DISCOUNT_RULE_REQUEST',
        entity: 'DiscountRule',
        details: JSON.stringify({
          name: created.name,
          type: created.type,
          scope: owner.scope,
          merchantId: ownerId,
        }),
      });
      return NextResponse.json(pending, { status: 201 });
    } catch (error) {
      console.error('Error creating discount rule request:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  async function PUT(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user) return NextResponse.json({ error: 'Not authorized' }, { status: 403 });

    try {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const id = typeof body['id'] === 'string' ? body['id'] : '';
      if (!id) return NextResponse.json({ error: 'ID is required' }, { status: 400 });

      const existing = await prisma.discountRule.findUnique({ where: { id }, select: RULE_SELECT });
      if (!existing)
        return NextResponse.json({ error: 'Discount rule not found' }, { status: 404 });
      // The owner never changes: a bank discount stays the bank's, a merchant's stays its.
      const scope = discountScope(existing);
      if (!canManage(user, scope, 'update', existing.merchant)) {
        return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
      }
      if (await pendingFor(id)) {
        return NextResponse.json(
          { error: 'A change to this discount is already waiting for approval.' },
          { status: 409 },
        );
      }

      const original = snapshot(existing);
      // Fields left out keep their current value (e.g. a status change alone).
      const parsed = parseDiscountInput({ ...original, ...body }, scope);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      const targetError = await checkTargets(parsed.value, existing.merchantId);
      if (targetError) return NextResponse.json({ error: targetError }, { status: 400 });

      const updated = toStored(parsed.value, existing.merchantId);
      const pending = await prisma.pendingChange.create({
        data: {
          entityType: ENTITY_TYPE,
          entityId: id,
          changeType: 'UPDATE',
          payload: JSON.stringify({
            original,
            updated,
            labels: await labelsFor(existing.merchant?.name ?? 'Bank', [original, updated]),
          }),
          createdById: user.id,
        },
      });

      await createAuditLog({
        actorId: user.id,
        action: 'UPDATE_DISCOUNT_RULE_REQUEST',
        entity: 'DiscountRule',
        entityId: id,
      });
      return NextResponse.json(pending);
    } catch (error) {
      console.error('Error updating discount rule request:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  async function DELETE(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user) return NextResponse.json({ error: 'Not authorized' }, { status: 403 });

    try {
      const { searchParams } = new URL(req.url);
      let id = searchParams.get('id');
      if (!id) {
        const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
        id = typeof body['id'] === 'string' ? body['id'] : null;
      }
      if (!id) return NextResponse.json({ error: 'ID is required' }, { status: 400 });

      const existing = await prisma.discountRule.findUnique({ where: { id }, select: RULE_SELECT });
      if (!existing)
        return NextResponse.json({ error: 'Discount rule not found' }, { status: 404 });
      if (!canManage(user, discountScope(existing), 'delete', existing.merchant)) {
        return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
      }
      if (await pendingFor(id)) {
        return NextResponse.json(
          { error: 'A change to this discount is already waiting for approval.' },
          { status: 409 },
        );
      }

      const original = snapshot(existing);
      const pending = await prisma.pendingChange.create({
        data: {
          entityType: ENTITY_TYPE,
          entityId: id,
          changeType: 'DELETE',
          payload: JSON.stringify({
            original,
            labels: await labelsFor(existing.merchant?.name ?? 'Bank', [original]),
          }),
          createdById: user.id,
        },
      });

      await createAuditLog({
        actorId: user.id,
        action: 'DELETE_DISCOUNT_RULE_REQUEST',
        entity: 'DiscountRule',
        entityId: id,
      });
      return NextResponse.json(pending);
    } catch (error) {
      console.error('Error deleting discount rule request:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET, POST, PUT, DELETE };
}

export type DiscountRulesRoute = ReturnType<typeof discountRulesRoute>;
