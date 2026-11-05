import { Injectable } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import {
  isMerchantPortalRole,
  parseStoredPermissions,
  PRIVILEGED_ROLE_NAMES,
} from '#modules/roles/domain/role-permissions.js';
import type {
  BuilderOptions,
  OptionResolver,
  ResolvedOption,
} from '../application/onboarding.ports.js';
import { text, type RegistrationPolicy } from '../application/policy.js';
import { branchLabel } from './prisma-onboarding.store.js';

function amharicOf(labels: string): string {
  try {
    const parsed = JSON.parse(labels) as Record<string, unknown>;
    return typeof parsed.am === 'string' ? parsed.am : '';
  } catch {
    return '';
  }
}

/**
 * Choices that live elsewhere in Gebeya: active product categories, branches
 * and districts, and AppCore reference data lists (active, valid today), so an
 * administrator maintains them where they already do.
 */
@Injectable()
export class PrismaOptionResolver implements OptionResolver {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  async resolve(policy: RegistrationPolicy): Promise<Record<string, ResolvedOption[]>> {
    const fields = policy.fields.filter((f) => f.enabled && f.options);
    const kinds = new Set(fields.map((f) => f.options!.kind));
    const codes = fields.flatMap((f) =>
      f.options?.kind === 'referenceData' ? [f.options.typeCode] : [],
    );
    const [categories, branches, districts, lists] = await Promise.all([
      kinds.has('productCategories') ? this.categories() : [],
      kinds.has('branches') ? this.branches() : [],
      kinds.has('districts') ? this.districts() : [],
      codes.length ? this.referenceItems(codes) : new Map<string, ResolvedOption[]>(),
    ]);
    const result: Record<string, ResolvedOption[]> = {};
    for (const field of fields) {
      const source = field.options!;
      result[field.key] =
        source.kind === 'static'
          ? source.options
          : source.kind === 'productCategories'
            ? categories
            : source.kind === 'branches'
              ? branches
              : source.kind === 'districts'
                ? districts
                : (lists.get(source.typeCode) ?? []);
    }
    return result;
  }

  async builderOptions(): Promise<BuilderOptions> {
    const [productCategories, branches, districts, types, roles] = await Promise.all([
      this.categories(),
      this.branches(),
      this.districts(),
      this.db.referenceDataType.findMany({
        where: { deletedAt: null },
        orderBy: { name: 'asc' },
        select: { code: true, name: true },
      }),
      this.db.role.findMany({
        where: { deletedAt: null },
        orderBy: { name: 'asc' },
        select: { name: true, permissions: true },
      }),
    ]);
    const items = await this.referenceItems(types.map((t) => t.code));
    return {
      productCategories,
      branches,
      districts,
      referenceLists: types.map((t) => ({
        code: t.code,
        name: t.name,
        items: items.get(t.code) ?? [],
      })),
      // A self-registered merchant gets a merchant portal role, never one of the bank's.
      roles: roles
        .filter(
          (r) =>
            !PRIVILEGED_ROLE_NAMES.includes(r.name.trim()) &&
            isMerchantPortalRole(parseStoredPermissions(r.permissions), r.name),
        )
        .map((r) => r.name),
    };
  }

  private async categories(): Promise<ResolvedOption[]> {
    const rows = await this.db.productCategory.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
    return rows.map((r) => ({ value: r.id, label: text(r.name) }));
  }

  private async branches(): Promise<ResolvedOption[]> {
    const rows = await this.db.branch.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, district: { select: { name: true } } },
    });
    return rows.map((r) => ({ value: r.id, label: text(branchLabel(r.name, r.district.name)) }));
  }

  private async districts(): Promise<ResolvedOption[]> {
    const rows = await this.db.district.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
    return rows.map((r) => ({ value: r.id, label: text(r.name) }));
  }

  /** Active items valid today of each list, in the list's order. */
  private async referenceItems(codes: string[]): Promise<Map<string, ResolvedOption[]>> {
    const now = new Date();
    const rows = await this.db.referenceDataItem.findMany({
      where: {
        type: { code: { in: [...new Set(codes)] }, deletedAt: null },
        active: true,
        deletedAt: null,
        AND: [
          { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
          { OR: [{ validTo: null }, { validTo: { gte: now } }] },
        ],
      },
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
      select: { code: true, label: true, labels: true, type: { select: { code: true } } },
    });
    const lists = new Map<string, ResolvedOption[]>();
    for (const row of rows) {
      const list = lists.get(row.type.code) ?? [];
      list.push({ value: row.code, label: text(row.label, amharicOf(row.labels)) });
      lists.set(row.type.code, list);
    }
    return lists;
  }
}
