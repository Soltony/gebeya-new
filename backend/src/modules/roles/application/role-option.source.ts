import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  OPTION_SOURCES,
  option,
  type OptionItem,
  type OptionSource,
  type OptionSourceRegistry,
  type OptionsRequest,
} from '#core/application/ports/option-source.port.js';
import { createPage, mapPage, type Page } from '#core/domain/pagination.js';
import type { Role } from '../domain/role.entity.js';
import { ROLE_REPOSITORY, type RoleRepository } from '../domain/role.repository.js';

/**
 * "roles" picker source (value = role code). Open to role readers and to
 * anyone who assigns roles (user administration, broadcasts by role).
 */
@Injectable()
export class RoleOptionSource implements OptionSource, OnModuleInit {
  readonly key = 'roles';
  readonly permissions = [
    'roles:read',
    'users:create',
    'users:update',
    'notifications:broadcast',
  ] as const;

  constructor(
    @Inject(OPTION_SOURCES) private readonly registry: OptionSourceRegistry,
    @Inject(ROLE_REPOSITORY) private readonly roles: RoleRepository,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async find(_principal: unknown, request: OptionsRequest): Promise<Page<OptionItem>> {
    const toOption = (r: Role) =>
      option(r.code, r.name, { hint: r.code, description: r.description });
    if (request.values) {
      // Roles created by the original application store no code (it is derived
      // from the name), so selected values resolve in memory, not by a column filter.
      const wanted = new Set(request.values.map((v) => v.toUpperCase()));
      const all = await this.roles.findPage({
        page: 1,
        pageSize: 1_000,
        sort: [{ field: 'name', direction: 'asc' }],
        filters: [],
      });
      const items = all.items.filter((r) => wanted.has(r.code)).map(toOption);
      return createPage(items, items.length, { page: 1, pageSize: Math.max(1, items.length) });
    }
    const page = await this.roles.findPage({
      page: request.page,
      pageSize: request.pageSize,
      sort: [{ field: 'name', direction: 'asc' }],
      search: request.search,
      filters: [],
    });
    return mapPage(page, toOption);
  }
}
