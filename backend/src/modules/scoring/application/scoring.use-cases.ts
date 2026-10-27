import { Inject, Injectable } from '@nestjs/common';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { badRequest, conflict, notFound } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  SPREADSHEET_READER,
  type SpreadsheetReader,
} from '#modules/gebeya-core/application/spreadsheet.port.js';
import {
  STAFF_DIRECTORY,
  type StaffDirectory,
} from '#modules/gebeya-core/application/staff-directory.port.js';
import {
  customParameters,
  eligibilityFilterFor,
  identifierColumn,
  identifierValues,
  MAX_UPLOAD_FILE_SIZE,
  rowObject,
  splitSheet,
  toCamelCase,
  XLSX_MIME,
} from '../domain/data-upload.js';
import { SCORING_STORE, type ScoringStore } from './scoring.ports.js';

const isPrismaCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === code;

export interface UploadInput {
  configId?: string;
  fileName?: string;
  mimeType?: string;
  content?: Buffer;
  productFilter?: boolean;
  productId?: string;
}

/** Credit score engine and data provisioning (moved from the scoring and settings routes). */
@Injectable()
export class ScoringUseCases {
  constructor(
    @Inject(SCORING_STORE) private readonly store: ScoringStore,
    @Inject(SPREADSHEET_READER) private readonly sheets: SpreadsheetReader,
    @Inject(STAFF_DIRECTORY) private readonly staff: StaffDirectory,
    private readonly audit: BusinessAudit,
  ) {}

  /** The engine screen: providers (scoped like settings), configs with uploads, parameters. */
  engine(actor: GebeyaActor) {
    return this.store.engineData(actor.loanProviderId ?? undefined);
  }

  async customParameters(providerId: string) {
    return customParameters(await this.store.configColumns(providerId));
  }

  history(providerId: string) {
    return this.store.scoringHistory(providerId);
  }

  async deleteHistory(id: string) {
    await this.store.deleteScoringHistory(id);
    return { message: 'History record deleted successfully' };
  }

  configs(providerId: string) {
    return this.store.configs(providerId);
  }

  createConfig(input: { providerId: string; name: string; columns: unknown }) {
    return this.store.createConfig(input);
  }

  updateConfig(id: string, input: { name: string; columns: unknown }) {
    return this.store.updateConfig(id, input);
  }

  async deleteConfig(id: string) {
    const productCount = await this.store.productsUsingConfig(id);
    if (productCount > 0) {
      throw conflict(
        `Cannot delete. This data source is currently used by ${productCount} product(s) via an eligibility list.`,
      );
    }
    try {
      await this.store.deleteConfig(id);
    } catch (error) {
      if (isPrismaCode(error, 'P2003')) {
        throw conflict('This configuration is in use and cannot be deleted.');
      }
      throw error;
    }
    return { message: 'Config deleted successfully' };
  }

  /**
   * Direct upload from the settings screen: an .xlsx of at most 10 MB whose
   * rows become provisioned data for the config's identifier column; optionally
   * the product's eligibility list.
   */
  async upload(
    actor: GebeyaActor,
    input: UploadInput,
    client: { ipAddress: string; userAgent: string },
  ) {
    if (!input.content || !input.configId) throw badRequest('File and configId are required');
    if (input.mimeType !== XLSX_MIME) {
      throw badRequest('Invalid file type. Only .xlsx files are allowed.');
    }
    if (input.content.length > MAX_UPLOAD_FILE_SIZE) {
      throw badRequest('File upload failed. Please try again.');
    }
    const config = await this.store.findConfig(input.configId);
    if (!config) throw notFound('Data Provisioning Config not found');

    const sheet = await this.sheets.readFirstSheet(input.content);
    const { headers: originalHeaders, rows } = splitSheet(sheet ? sheet.rows.map((r) => r.cells) : []);
    const camelCaseHeaders = originalHeaders.map(toCamelCase);

    const idColumnConfig = identifierColumn(config.columns);
    if (!idColumnConfig) throw badRequest('No identifier column found in config');
    const idColumnIndex = originalHeaders.findIndex((h) => h === idColumnConfig.name);
    const idList = identifierValues(rows, idColumnIndex);

    try {
      const newUpload = await this.store.storeUpload({
        configId: config.id,
        fileName: input.fileName ?? 'upload.xlsx',
        uploadedBy: await this.staff.displayName(actor.id),
        idKey: toCamelCase(idColumnConfig.name),
        rows: rows.map((row) => rowObject(camelCaseHeaders, row)),
      });

      if (input.productFilter && input.productId) {
        await this.store.setProductEligibility(
          input.productId,
          newUpload.id,
          eligibilityFilterFor(idColumnConfig.name, idList),
        );
        await this.audit.log({
          actorId: actor.id,
          action: 'DATA_PROVISIONING_FILTER_UPLOAD',
          entity: 'PRODUCT',
          entityId: input.productId,
          details: { uploadId: newUpload.id, fileName: input.fileName, rows: rows.length },
          ...client,
        });
      } else {
        await this.audit.log({
          actorId: actor.id,
          action: 'DATA_PROVISIONING_UPLOAD',
          entity: 'PROVIDER',
          entityId: config.providerId,
          details: { uploadId: newUpload.id, fileName: input.fileName, rows: rows.length },
          ...client,
        });
      }
      return newUpload;
    } catch (error) {
      if (isPrismaCode(error, 'P2002')) {
        throw badRequest(
          'Duplicate data entry found in file. Please ensure identifiers are unique within the file.',
        );
      }
      if (isPrismaCode(error, 'P2003')) {
        throw badRequest(
          'Foreign key constraint failed. Please verify identifier values in the uploaded file.',
        );
      }
      throw error;
    }
  }

  async deleteUpload(actor: GebeyaActor, uploadId: string, client: { ipAddress: string; userAgent: string }) {
    const upload = await this.store.findUpload(uploadId);
    if (!upload) throw notFound('Upload not found or already deleted.');
    try {
      await this.store.deleteUpload(uploadId);
    } catch (error) {
      if (isPrismaCode(error, 'P2025')) throw notFound('Upload not found or already deleted.');
      throw error;
    }
    await this.audit.log({
      actorId: actor.id,
      action: 'DATA_PROVISIONING_DELETE',
      entity: 'PROVIDER',
      entityId: upload.configId,
      details: { uploadId, fileName: upload.fileName },
      ...client,
    });
    return { message: 'Upload and all associated data have been deleted successfully.' };
  }

  async viewUpload(uploadId: string, page: number, limit: number) {
    const { data, totalRows } = await this.store.uploadRows(uploadId, page, limit);
    return { data, page, limit, totalRows, totalPages: Math.ceil(totalRows / limit) };
  }
}
