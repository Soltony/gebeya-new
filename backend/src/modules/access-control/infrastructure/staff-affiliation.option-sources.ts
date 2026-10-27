import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  OPTION_SOURCES,
  option,
  type OptionItem,
  type OptionSource,
  type OptionSourceRegistry,
  type OptionsRequest,
} from '#core/application/ports/option-source.port.js';
import type { Principal } from '#core/application/security/principal.js';
import { createPage, pageOffset, type Page } from '#core/domain/pagination.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';

/**
 * Pickers of the user form (AppCore Users page, which replaced Gebeya's Access
 * Control): the loan provider, merchant and branch a staff account belongs to.
 * Browsing lists what the caller may assign (the original rules: provider staff
 * pick their own provider, branch staff the merchants of their branch); labels
 * of values already on an account always resolve.
 */

/** Users administration (the table shows the names; the form assigns them). */
const USER_ADMIN = ['users:read', 'users:create', 'users:update'] as const;

interface NamedRow {
  id: string;
  name: string;
}

type Where = Record<string, unknown>;

async function namedPage(
  find: (args: { where: Where; skip?: number; take?: number }) => Promise<NamedRow[]>,
  count: (args: { where: Where }) => Promise<number>,
  request: OptionsRequest,
  scope: Where,
  hint?: (row: NamedRow) => string | null,
): Promise<Page<OptionItem>> {
  if (request.values) {
    const rows = await find({ where: { id: { in: request.values } } });
    const items = rows.map((r) => option(r.id, r.name, { hint: hint?.(r) ?? null }));
    return createPage(items, items.length, { page: 1, pageSize: Math.max(1, items.length) });
  }
  const where: Where = {
    ...scope,
    ...(request.search ? { name: { contains: request.search } } : {}),
  };
  const [rows, total] = await Promise.all([
    find({ where, skip: pageOffset(request), take: request.pageSize }),
    count({ where }),
  ]);
  return createPage(
    rows.map((r) => option(r.id, r.name, { hint: hint?.(r) ?? null })),
    total,
    request,
  );
}

const superUser = (p: Principal) => p.permissions.includes('*');

@Injectable()
export class LoanProviderOptionSource implements OptionSource, OnModuleInit {
  readonly key = 'loan-providers';
  readonly permissions = USER_ADMIN;

  constructor(
    @Inject(OPTION_SOURCES) private readonly registry: OptionSourceRegistry,
    private readonly db: PrismaService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  find(principal: Principal, request: OptionsRequest): Promise<Page<OptionItem>> {
    const own = principal.attributes['loanProviderId'] ?? null;
    // Only a Super Admin assigns any provider; other staff their own (none when untied).
    const scope: Where = superUser(principal) ? {} : { id: own ?? '__none__' };
    return namedPage(
      (args) =>
        this.db.client.loanProvider.findMany({
          ...args,
          select: { id: true, name: true },
          orderBy: { displayOrder: 'asc' },
        }),
      (args) => this.db.client.loanProvider.count(args),
      request,
      scope,
    );
  }
}

@Injectable()
export class MerchantOptionSource implements OptionSource, OnModuleInit {
  readonly key = 'merchants';
  readonly permissions = USER_ADMIN;

  constructor(
    @Inject(OPTION_SOURCES) private readonly registry: OptionSourceRegistry,
    private readonly db: PrismaService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  find(principal: Principal, request: OptionsRequest): Promise<Page<OptionItem>> {
    const branch = principal.attributes['branchCode'] ?? null;
    const scope: Where = !superUser(principal) && branch ? { branchId: branch } : {};
    return namedPage(
      (args) =>
        this.db.client.merchant.findMany({
          ...args,
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
      (args) => this.db.client.merchant.count(args),
      request,
      scope,
    );
  }
}

@Injectable()
export class BranchOptionSource implements OptionSource, OnModuleInit {
  readonly key = 'branches';
  readonly permissions = USER_ADMIN;

  constructor(
    @Inject(OPTION_SOURCES) private readonly registry: OptionSourceRegistry,
    private readonly db: PrismaService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async find(_principal: Principal, request: OptionsRequest): Promise<Page<OptionItem>> {
    const districts = new Map<string, string>();
    const page = await namedPage(
      async (args) => {
        const rows = await this.db.client.branch.findMany({
          ...args,
          select: { id: true, name: true, district: { select: { name: true } } },
          orderBy: { name: 'asc' },
        });
        for (const r of rows) districts.set(r.id, r.district.name);
        return rows;
      },
      (args) => this.db.client.branch.count(args),
      request,
      {},
      (r) => districts.get(r.id) ?? null,
    );
    return page;
  }
}
