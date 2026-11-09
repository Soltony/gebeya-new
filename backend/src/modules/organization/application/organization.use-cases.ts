import { Inject, Injectable } from '@nestjs/common';
import { checkUpload } from '#core/domain/uploads.js';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import {
  CHANGE_REQUESTS,
  type ChangeRequestSubmitter,
} from '#modules/gebeya-core/application/change-request.port.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
} from '#modules/gebeya-core/application/gebeya-error.js';
import {
  cellText,
  SPREADSHEET_READER,
  type SpreadsheetReader,
} from '#modules/gebeya-core/application/spreadsheet.port.js';
import { DuplicateNameError, ORGANIZATION_STORE, type OrganizationStore } from './organization.ports.js';

/** A branch list is a short sheet (name, status). */
const MAX_BULK_FILE_BYTES = 5 * 1024 * 1024;

/** Districts and branches (module key `branch`), moved from gebeya/src/app/api/districts. */
@Injectable()
export class DistrictUseCases {
  constructor(
    @Inject(ORGANIZATION_STORE) private readonly store: OrganizationStore,
    private readonly audit: BusinessAudit,
  ) {}

  list() {
    return this.store.listDistricts();
  }

  async create(actor: GebeyaActor, input: { name?: string; status?: string }) {
    const name = input.name?.trim();
    if (!name) throw badRequest('Name is required');
    try {
      const district = await this.store.createDistrict({ name, status: input.status || 'ACTIVE' });
      await this.audit.log({
        actorId: actor.id,
        action: 'CREATE_DISTRICT',
        entity: 'District',
        entityId: district.id,
        details: { name: input.name },
      });
      return district;
    } catch (error) {
      if (error instanceof DuplicateNameError)
        throw conflict('A district with this name already exists');
      throw error;
    }
  }

  async update(actor: GebeyaActor, id: string, input: { name?: string; status?: string }) {
    const name = input.name?.trim();
    if (!name) throw badRequest('Name is required');
    try {
      const updated = await this.store.updateDistrict(id, { name, status: input.status });
      await this.audit.log({
        actorId: actor.id,
        action: 'UPDATE_DISTRICT',
        entity: 'District',
        entityId: id,
      });
      return updated;
    } catch (error) {
      if (error instanceof DuplicateNameError)
        throw conflict('A district with this name already exists');
      throw error;
    }
  }

  async remove(actor: GebeyaActor, id: string) {
    await this.store.deleteDistrict(id);
    await this.audit.log({ actorId: actor.id, action: 'DELETE_DISTRICT', entity: 'District', entityId: id });
    return { success: true };
  }
}

@Injectable()
export class BranchUseCases {
  constructor(
    @Inject(ORGANIZATION_STORE) private readonly store: OrganizationStore,
    @Inject(SPREADSHEET_READER) private readonly sheets: SpreadsheetReader,
    private readonly audit: BusinessAudit,
  ) {}

  list(districtId?: string) {
    return this.store.listBranches(districtId);
  }

  async create(actor: GebeyaActor, input: { name?: string; districtId?: string; status?: string }) {
    const name = input.name?.trim();
    if (!name) throw badRequest('Name is required');
    if (!input.districtId) throw badRequest('District is required');
    try {
      const branch = await this.store.createBranch({
        name,
        districtId: input.districtId,
        status: input.status || 'ACTIVE',
      });
      await this.audit.log({
        actorId: actor.id,
        action: 'CREATE_BRANCH',
        entity: 'Branch',
        entityId: branch.id,
        details: { name: input.name, districtId: input.districtId },
      });
      return branch;
    } catch (error) {
      if (error instanceof DuplicateNameError) {
        throw conflict('A branch with this name already exists in this district');
      }
      throw error;
    }
  }

  async update(
    actor: GebeyaActor,
    id: string,
    input: { name?: string; districtId?: string; status?: string },
  ) {
    const name = input.name?.trim();
    if (!name) throw badRequest('Name is required');
    try {
      const updated = await this.store.updateBranch(id, {
        name,
        districtId: input.districtId,
        status: input.status,
      });
      await this.audit.log({ actorId: actor.id, action: 'UPDATE_BRANCH', entity: 'Branch', entityId: id });
      return updated;
    } catch (error) {
      if (error instanceof DuplicateNameError) {
        throw conflict('A branch with this name already exists in this district');
      }
      throw error;
    }
  }

  async remove(actor: GebeyaActor, id: string) {
    await this.store.deleteBranch(id);
    await this.audit.log({ actorId: actor.id, action: 'DELETE_BRANCH', entity: 'Branch', entityId: id });
    return { success: true };
  }

  /**
   * Bulk upload: column A = branch name (required), column B = status
   * (ACTIVE / INACTIVE, default ACTIVE); row 1 is the header. Names that already
   * exist in the district are skipped.
   */
  async bulkCreate(
    actor: GebeyaActor,
    input: { districtId?: string; file?: Buffer; fileName?: string },
  ) {
    if (!input.file) throw badRequest('File is required');
    if (!input.districtId) throw badRequest('District is required');
    // An .xlsx workbook by its content (and name, when given) before it is parsed.
    const upload = checkUpload({
      bytes: input.file,
      name: input.fileName,
      allowed: ['xlsx'],
      maxBytes: MAX_BULK_FILE_BYTES,
    });
    if (!upload.ok) throw badRequest(upload.message);
    const district = await this.store.findDistrict(input.districtId);
    if (!district) throw notFound('District not found');

    const sheet = await this.sheets.readFirstSheet(input.file);
    if (!sheet) throw badRequest('No worksheet found in file');

    const branches: Array<{ name: string; status: string }> = [];
    const parseErrors: string[] = [];
    for (const row of sheet.rows) {
      if (row.rowNumber === 1) continue; // header row
      const name = cellText(row.cells[0])?.trim();
      const rawStatus = cellText(row.cells[1])?.trim()?.toUpperCase();
      const status = rawStatus && ['ACTIVE', 'INACTIVE'].includes(rawStatus) ? rawStatus : 'ACTIVE';
      if (!name) {
        parseErrors.push(`Row ${row.rowNumber}: Branch name is required`);
        continue;
      }
      branches.push({ name, status });
    }
    if (parseErrors.length > 0) {
      throw badRequest('Validation errors in file', { errors: parseErrors });
    }
    if (branches.length === 0) {
      throw badRequest('No valid branch rows found in file (ensure data starts from row 2)');
    }

    let created = 0;
    const skipped: string[] = [];
    for (const b of branches) {
      if (await this.store.tryCreateBranch({ name: b.name, districtId: district.id, status: b.status })) {
        created++;
      } else {
        skipped.push(b.name);
      }
    }
    await this.audit.log({
      actorId: actor.id,
      action: 'BULK_CREATE_BRANCHES',
      entity: 'Branch',
      details: {
        districtId: district.id,
        districtName: district.name,
        created,
        skipped: skipped.length,
      },
    });
    return { created, skipped, total: branches.length };
  }
}

export interface StockLocationInput {
  name?: string;
  address?: string | null;
  contactInfo?: string | null;
  branchId?: string | null;
  status?: string;
}

/**
 * Stock locations. Changes go through maker–checker (entity type
 * MerchantLocation); merchant users only see and change their own locations.
 */
@Injectable()
export class StockLocationUseCases {
  constructor(
    @Inject(ORGANIZATION_STORE) private readonly store: OrganizationStore,
    @Inject(CHANGE_REQUESTS) private readonly changes: ChangeRequestSubmitter,
    private readonly audit: BusinessAudit,
  ) {}

  list(actor: GebeyaActor) {
    return this.store.listStockLocations(actor.merchantId);
  }

  async requestCreate(actor: GebeyaActor, input: StockLocationInput) {
    const name = input.name?.trim();
    if (!name) throw badRequest('Name is required');
    const pending = await this.changes.submit({
      entityType: 'MerchantLocation',
      changeType: 'CREATE',
      payload: {
        created: {
          name,
          address: input.address || null,
          contactInfo: input.contactInfo || null,
          branchId: input.branchId || null,
          merchantId: actor.merchantId || null,
          status: input.status || 'ACTIVE',
        },
      },
      createdById: actor.id,
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'CREATE_STOCK_LOCATION_REQUEST',
      entity: 'StockLocation',
      details: { name: input.name },
    });
    return pending;
  }

  async requestUpdate(actor: GebeyaActor, id: string, input: StockLocationInput) {
    const existing = await this.ownedLocation(actor, id);
    const pending = await this.changes.submit({
      entityType: 'MerchantLocation',
      entityId: id,
      changeType: 'UPDATE',
      payload: {
        original: existing,
        updated: {
          name: input.name || existing.name,
          address: input.address ?? existing.address,
          contactInfo: input.contactInfo ?? existing.contactInfo,
          branchId: input.branchId !== undefined ? input.branchId || null : existing.branchId,
          status: input.status || existing.status,
        },
      },
      createdById: actor.id,
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'UPDATE_STOCK_LOCATION_REQUEST',
      entity: 'StockLocation',
      entityId: id,
    });
    return pending;
  }

  async requestDelete(actor: GebeyaActor, id: string) {
    const existing = await this.ownedLocation(actor, id);
    const pending = await this.changes.submit({
      entityType: 'MerchantLocation',
      entityId: id,
      changeType: 'DELETE',
      payload: { original: existing },
      createdById: actor.id,
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'DELETE_STOCK_LOCATION_REQUEST',
      entity: 'StockLocation',
      entityId: id,
    });
    return pending;
  }

  private async ownedLocation(actor: GebeyaActor, id: string) {
    const existing = await this.store.findStockLocation(id);
    if (!existing) throw notFound('Location not found');
    // Merchant users can only change their own locations.
    if (actor.merchantId && existing.merchantId !== actor.merchantId) throw forbidden('Not authorized');
    return existing;
  }
}
