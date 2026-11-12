/* Moved from gebeya/src/app/api/merchants/variants/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts),
   except that merchant and branch staff reach only their own items' variants (the
   original let any merchant user change or delete any merchant's variants and prices). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** /api/merchants/variants — item variants. */
export function merchantVariantsRoute(deps: ScriptDeps) {
  const { prisma, createAuditLog, console, getUserFromSession } = deps;

  type Staff = { merchantId: string | null; branchId: string | null };

  /** Items a merchant's own users (their merchant) or branch staff (their branch) reach. */
  const itemScope = (user: Staff) =>
    user.merchantId
      ? { merchantId: user.merchantId }
      : user.branchId
        ? { merchant: { branchId: user.branchId } }
        : {};

  async function ownItem(user: Staff, itemId: unknown): Promise<boolean> {
    if (typeof itemId !== 'string' || !itemId) return false;
    return !!(await prisma.item.findFirst({
      where: { id: itemId, ...itemScope(user) },
      select: { id: true },
    }));
  }

  async function ownVariant(user: Staff, variantId: unknown): Promise<boolean> {
    if (typeof variantId !== 'string' || !variantId) return false;
    return !!(await prisma.itemVariant.findFirst({
      where: { id: variantId, item: itemScope(user) },
      select: { id: true },
    }));
  }

  async function GET(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user || !user.permissions?.['merchants']?.read) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const { searchParams } = new URL(req.url);
      const itemId = searchParams.get('itemId');
      const where: any = { item: itemScope(user) };
      if (itemId) where.itemId = itemId;

      const variants = await prisma.itemVariant.findMany({
        where,
        include: { item: { select: { id: true, name: true, merchantId: true } } },
        orderBy: { createdAt: 'desc' },
      });
      return NextResponse.json(variants);
    } catch (error) {
      console.error('Error fetching variants:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  async function POST(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user || !user.permissions?.['merchants']?.create) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const { itemId, name, size, color, material, price, status } = await req.json();
      if (!itemId || !name || price == null) {
        return NextResponse.json(
          { error: 'itemId, name, and price are required' },
          { status: 400 },
        );
      }
      if (!(await ownItem(user, itemId))) {
        return NextResponse.json({ error: 'Item not found' }, { status: 404 });
      }

      const variant = await prisma.itemVariant.create({
        data: {
          itemId,
          name,
          size: size || null,
          color: color || null,
          material: material || null,
          price: parseFloat(price),
          status: status || 'ACTIVE',
        },
      });

      await createAuditLog({
        actorId: user.id,
        action: 'CREATE_ITEM_VARIANT',
        entity: 'ItemVariant',
        entityId: variant.id,
        details: JSON.stringify({ itemId, name }),
      });
      return NextResponse.json(variant, { status: 201 });
    } catch (error) {
      console.error('Error creating variant:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  async function PUT(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user || !user.permissions?.['merchants']?.update) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const { id, name, size, color, material, price, status } = await req.json();
      if (!id) return NextResponse.json({ error: 'ID is required' }, { status: 400 });
      if (!(await ownVariant(user, id))) {
        return NextResponse.json({ error: 'Variant not found' }, { status: 404 });
      }

      const updated = await prisma.itemVariant.update({
        where: { id },
        data: {
          ...(name && { name }),
          size: size ?? undefined,
          color: color ?? undefined,
          material: material ?? undefined,
          ...(price != null && { price: parseFloat(price) }),
          ...(status && { status }),
        },
      });

      await createAuditLog({
        actorId: user.id,
        action: 'UPDATE_ITEM_VARIANT',
        entity: 'ItemVariant',
        entityId: id,
      });
      return NextResponse.json(updated);
    } catch (error) {
      console.error('Error updating variant:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  async function DELETE(req: NextRequest) {
    const user = await getUserFromSession();
    if (!user || !user.permissions?.['merchants']?.delete) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const { searchParams } = new URL(req.url);
      const id = searchParams.get('id');
      if (!id) return NextResponse.json({ error: 'ID is required' }, { status: 400 });
      if (!(await ownVariant(user, id))) {
        return NextResponse.json({ error: 'Variant not found' }, { status: 404 });
      }

      await prisma.itemVariant.delete({ where: { id } });
      await createAuditLog({
        actorId: user.id,
        action: 'DELETE_ITEM_VARIANT',
        entity: 'ItemVariant',
        entityId: id,
      });
      return NextResponse.json({ success: true });
    } catch (error) {
      console.error('Error deleting variant:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET, POST, PUT, DELETE };
}

export type MerchantVariantsRoute = ReturnType<typeof merchantVariantsRoute>;
