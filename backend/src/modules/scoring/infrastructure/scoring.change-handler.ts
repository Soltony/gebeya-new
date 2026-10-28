/* Payloads and uploaded rows are free-form JSON (ported as-is). */
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import {
  CHANGE_REQUEST_FILES,
  type ChangeActorContext,
  type ChangeHandler,
  type ChangeRequestFiles,
  type PendingChangeRecord,
} from '#modules/change-requests/application/change-request.ports.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
} from '#modules/gebeya-core/application/gebeya-error.js';
import {
  SPREADSHEET_READER,
  type SpreadsheetReader,
} from '#modules/gebeya-core/application/spreadsheet.port.js';
import {
  STAFF_DIRECTORY,
  type StaffDirectory,
} from '#modules/gebeya-core/application/staff-directory.port.js';
import { SCORING_STORE, type ScoringStore } from '../application/scoring.ports.js';
import {
  cellValue,
  customParameters,
  eligibilityFilterFor,
  identifierOf,
  identifierValues,
  MAX_UPLOAD_FILE_SIZE,
  rowObject,
  toCamelCase,
} from '../domain/data-upload.js';
import {
  checkScoringConfig,
  tierCoverageProblems,
  type ConfigParameter,
} from '../domain/scoring-config.js';

/** Customer info fetched from the bank for every borrower (borrowers module); kept by name. */
const EXTERNAL_CUSTOMER_INFO = 'ExternalCustomerInfo';

/** Several problems in one message (the maker sees it as is). */
function refusal(problems: string[]) {
  const shown = problems.slice(0, 5).join(' ');
  const more = problems.length > 5 ? ` (and ${problems.length - 5} more)` : '';
  return badRequest(problems.length === 1 ? shown : `${problems.length} problems: ${shown}${more}`, {
    problems,
  });
}

/**
 * Maker–checker for the scoring engine: data provisioning configs, provisioning
 * uploads (adding and removing), product eligibility lists and scoring rules
 * with their history. Every change is checked when it is requested (scope,
 * validity, nothing else pending for the same thing) and checked again when it
 * is approved, since the data may have changed in between.
 */
@Injectable()
export class ScoringChangeHandler implements ChangeHandler {
  readonly entityTypes = [
    'EligibilityList',
    'DataProvisioningConfig',
    'DataProvisioningUpload',
    'ScoringRules',
  ] as const;

  constructor(
    private readonly db: PrismaService,
    @Inject(SPREADSHEET_READER) private readonly sheets: SpreadsheetReader,
    @Inject(SCORING_STORE) private readonly store: ScoringStore,
    @Inject(STAFF_DIRECTORY) private readonly staff: StaffDirectory,
    @Inject(CHANGE_REQUEST_FILES) private readonly files: ChangeRequestFiles,
  ) {}

  async onSubmit(
    change: { entityType: string; entityId?: string | null; changeType: string; payload: string },
    actor: GebeyaActor,
  ): Promise<void> {
    let data: any;
    try {
      data = JSON.parse(change.payload);
    } catch {
      throw badRequest('The change could not be read.');
    }
    switch (change.entityType) {
      case 'ScoringRules':
        await this.checkScoringRules(change.entityId ?? '', data, actor, true);
        return;
      case 'DataProvisioningConfig':
        await this.checkConfigChange(change.changeType, change.entityId ?? null, data, actor, true);
        return;
      case 'DataProvisioningUpload':
        if (change.changeType === 'DELETE') {
          await this.checkUploadDeletion(change.entityId ?? '', actor, true);
          return;
        }
        await this.checkUploadFile(data, actor);
        return;
      case 'EligibilityList':
        await this.checkUploadFile(data, actor);
        return;
    }
  }

  async apply(change: PendingChangeRecord, ctx: ChangeActorContext): Promise<void> {
    const prisma = this.db.client;
    const { changeType } = change;
    const entityId = change.entityId as string;
    const data = JSON.parse(change.payload);

    switch (change.entityType) {
      case 'EligibilityList':
        if (changeType === 'CREATE') await this.applyEligibilityList(change, data);
        return;
      case 'DataProvisioningUpload':
        if (changeType === 'CREATE') await this.applyDataProvisioningUpload(change, data);
        else if (changeType === 'DELETE') {
          await this.checkUploadDeletion(entityId, null, false);
          await this.store.deleteUpload(entityId);
        }
        return;
      case 'DataProvisioningConfig':
        await this.checkConfigChange(changeType, entityId ?? null, data, null, false);
        if (changeType === 'UPDATE') {
          await prisma.dataProvisioningConfig.update({
            where: { id: entityId },
            data: { name: data.updated.name, columns: JSON.stringify(data.updated.columns) },
          });
        } else if (changeType === 'CREATE') {
          await prisma.dataProvisioningConfig.create({
            data: {
              providerId: data.created.providerId,
              name: data.created.name,
              columns: JSON.stringify(data.created.columns),
            },
          });
        } else if (changeType === 'DELETE') {
          await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            await tx.loanProduct.updateMany({
              where: { dataProvisioningConfigId: entityId },
              data: { dataProvisioningConfigId: null, eligibilityUploadId: null, eligibilityFilter: null },
            });
            await tx.provisionedData.deleteMany({ where: { configId: entityId } });
            await tx.dataProvisioningUpload.deleteMany({ where: { configId: entityId } });
            await tx.dataProvisioningConfig.delete({ where: { id: entityId } });
          });
        }
        return;
      case 'ScoringRules': {
        const parameters = await this.checkScoringRules(entityId, data, null, false);
        await prisma.$transaction(async (tx) => {
          const historyRecord = await tx.scoringConfigurationHistory.create({
            data: {
              providerId: entityId,
              parameters: JSON.stringify(parameters),
              submittedById: change.createdById,
              approvedById: ctx.actorId,
            },
          });
          await tx.scoringConfigurationProduct.createMany({
            data: (data.appliedProductIds as string[]).map((productId) => ({
              configId: historyRecord.id,
              productId,
              assignedBy: change.createdById,
            })),
          });
          await tx.scoringParameter.deleteMany({ where: { providerId: entityId } });
          for (const param of parameters) {
            await tx.scoringParameter.create({
              data: {
                providerId: entityId,
                name: param.name,
                weight: param.weight,
                rules: { create: param.rules },
              },
            });
          }
        });
        return;
      }
      default:
        throw new Error(`Unsupported entity type: ${change.entityType}`);
    }
  }

  // ── Checks ───────────────────────────────────────────────────────────────────

  /** Staff tied to a provider change only that provider's scoring. */
  private assertScope(actor: GebeyaActor | null, providerId: string | null) {
    if (!providerId) throw notFound('Provider not found.');
    if (actor?.loanProviderId && actor.loanProviderId !== providerId) {
      throw forbidden("You can only change your own provider's scoring.");
    }
  }

  /**
   * A scoring configuration: valid rules on fields the provider's data supplies, for products
   * of the provider whose loan amount tiers cover every score it can give. Returns it normalised.
   */
  private async checkScoringRules(
    providerId: string,
    data: any,
    actor: GebeyaActor | null,
    submitting: boolean,
  ): Promise<ConfigParameter[]> {
    if (!(await this.store.providerExists(providerId))) throw notFound('Provider not found.');
    if (submitting) {
      this.assertScope(actor, providerId);
      if ((await this.store.pendingChanges('ScoringRules', [providerId])).length > 0) {
        throw conflict(
          'A scoring change for this provider is already awaiting approval. Wait for it to be approved or rejected.',
        );
      }
    }

    const [columns, statementParameters] = await Promise.all([
      this.store.configColumns(providerId),
      this.store.statementParameters(),
    ]);
    const fields = customParameters(columns, statementParameters).map((f) => f.value);
    const { parameters, problems } = checkScoringConfig(data?.updated, fields);

    const productIds: string[] = Array.isArray(data?.appliedProductIds)
      ? data.appliedProductIds.map(String)
      : [];
    const products = await this.store.productTiers(productIds);
    if (productIds.length === 0) problems.push('Choose at least one product to apply the rules to.');
    else if (
      products.length !== productIds.length ||
      products.some((p) => p.providerId !== providerId)
    ) {
      problems.push("Some of the products are not this provider's products.");
    }
    problems.push(...tierCoverageProblems(parameters, products));

    if (problems.length > 0) {
      if (submitting) throw refusal(problems);
      throw conflict(`This change can no longer be applied: ${problems.join(' ')}`, { problems });
    }
    return parameters;
  }

  private async checkConfigChange(
    changeType: string,
    configId: string | null,
    data: any,
    actor: GebeyaActor | null,
    submitting: boolean,
  ) {
    const target = data?.created ?? data?.updated;
    if (changeType !== 'DELETE') {
      const name = String(target?.name ?? '').trim();
      const columns: any[] = Array.isArray(target?.columns) ? target.columns : [];
      if (!name) throw badRequest('Enter a name for the data type.');
      if (columns.filter((c) => c?.isIdentifier).length !== 1) {
        throw badRequest('Mark exactly one column as the customer identifier.');
      }
    }

    if (changeType === 'CREATE') {
      if (submitting) this.assertScope(actor, String(target?.providerId ?? '') || null);
      if (String(target?.name).trim() === EXTERNAL_CUSTOMER_INFO) {
        throw badRequest(`"${EXTERNAL_CUSTOMER_INFO}" is created automatically; choose another name.`);
      }
      return;
    }

    const config = configId ? await this.store.findConfig(configId) : null;
    if (!config) throw notFound('Data type not found.');
    if (submitting) {
      this.assertScope(actor, config.providerId);
      if ((await this.store.pendingChanges('DataProvisioningConfig', [config.id])).length > 0) {
        throw conflict('A change to this data type is already awaiting approval.');
      }
    }
    if (config.name === EXTERNAL_CUSTOMER_INFO) {
      if (changeType === 'DELETE') {
        throw conflict(
          `${EXTERNAL_CUSTOMER_INFO} holds the customer info fetched from the bank for every borrower; it cannot be deleted.`,
        );
      }
      if (String(target?.name).trim() !== EXTERNAL_CUSTOMER_INFO) {
        throw conflict(`${EXTERNAL_CUSTOMER_INFO} is found by its name; it cannot be renamed.`);
      }
    }
    if (changeType === 'DELETE') {
      const products = await this.store.productsUsingConfig(config.id);
      if (products > 0) {
        throw conflict(
          `Cannot delete. This data type is used by ${products} product(s) via an eligibility list.`,
        );
      }
    }
  }

  /** Removing an upload: it must not be a product's current eligibility list. */
  private async checkUploadDeletion(uploadId: string, actor: GebeyaActor | null, submitting: boolean) {
    const upload = await this.store.findUploadUsage(uploadId);
    if (!upload) throw notFound('Upload not found or already deleted.');
    if (submitting) {
      this.assertScope(actor, upload.providerId);
      if ((await this.store.pendingChanges('DataProvisioningUpload', [upload.id])).length > 0) {
        throw conflict('Removing this upload is already awaiting approval.');
      }
    }
    if (upload.eligibilityOf > 0) {
      throw conflict(
        `"${upload.fileName}" is a product's current eligibility list; replace or remove it in the product settings.`,
      );
    }
  }

  /** Uploads submitted for approval must carry a readable .xlsx file of at most 10 MB. */
  private async checkUploadFile(data: any, actor: GebeyaActor) {
    const refuse = () => badRequest('File upload failed. Please try again.');
    const created = data?.created;
    const fileContent = created?.fileContent;
    const fileName = created?.fileName;
    if (!fileContent || !fileName) throw refuse();
    const buffer = Buffer.from(String(fileContent), 'base64');
    if (buffer.length > MAX_UPLOAD_FILE_SIZE) throw refuse();
    if (!/\.xlsx$/i.test(String(fileName))) throw badRequest('Only .xlsx files are allowed.');
    const config = created?.configId ? await this.store.findConfig(String(created.configId)) : null;
    if (!config) throw notFound('Data type not found.');
    this.assertScope(actor, config.providerId);
    if (created?.productId) {
      const productProvider = await this.store.productProvider(String(created.productId));
      if (productProvider !== config.providerId) throw notFound('Product not found.');
    }
    let sheet: Awaited<ReturnType<ScoringChangeHandler['readSheet']>>;
    try {
      sheet = await this.readSheet(buffer, config, false);
    } catch (error) {
      // A missing identifier column is said as is; an unreadable workbook gets the usual answer.
      const message = error instanceof Error ? error.message : '';
      throw /identifier column/i.test(message) ? badRequest(message) : refuse();
    }
    if (sheet.unsafe > 0) {
      throw badRequest(
        `${sheet.unsafe} identifier(s) are numbers too long for Excel to keep exactly (over 15 digits), ` +
          'so their last digits are lost. Format the identifier column as Text and enter them again.',
      );
    }
  }

  // ── Uploads ──────────────────────────────────────────────────────────────────

  /**
   * The first worksheet: headers, data rows (cell values as shown: formula results, plain text)
   * and the identifier column, whose values are normalised as they will be stored.
   */
  private async readSheet(buffer: Buffer, config: { columns: string }, phonesTo251: boolean) {
    const idColumnConfig = JSON.parse(config.columns).find((c: any) => c.isIdentifier);
    if (!idColumnConfig) throw new Error('No identifier column found in config');
    const sheet = await this.sheets.readFirstSheet(buffer);
    const [header, ...dataRows] = sheet?.rows ?? [];
    const originalHeaders = (header?.cells ?? []).map((h) => String(cellValue(h) ?? ''));
    // Headers are matched as the upload screen checks them: case, spaces and punctuation aside.
    const idColumnIndex = originalHeaders.findIndex(
      (h) => toCamelCase(h).toLowerCase() === toCamelCase(idColumnConfig.name).toLowerCase(),
    );
    if (idColumnIndex === -1) {
      throw new Error(`Identifier column "${idColumnConfig.name}" not found in uploaded file.`);
    }
    let unsafe = 0;
    const rows = dataRows.map((row) => {
      const cells = row.cells.map(cellValue);
      const identifier = identifierOf(row.cells[idColumnIndex], row.numFmts?.[idColumnIndex], phonesTo251);
      if (identifier.unsafe) unsafe++;
      cells[idColumnIndex] = identifier.id;
      return cells;
    });
    return { originalHeaders, rows, idColumnIndex, idColumnName: idColumnConfig.name as string, unsafe };
  }

  /** The submitted file: kept apart from the payload (created.fileId), or inline in older requests. */
  private async fileOf(data: any) {
    const { fileContent, fileId, fileName, configId, phonesTo251 } = data.created ?? {};
    const buffer = fileContent
      ? Buffer.from(fileContent, 'base64')
      : fileId
        ? await this.files.content(String(fileId))
        : null;
    if (!buffer) throw new Error('File upload failed. Please try again.');
    if (buffer.length > MAX_UPLOAD_FILE_SIZE) throw new Error('File upload failed. Please try again.');

    const config = await this.store.findConfig(configId);
    if (!config) throw new Error('Data Provisioning Config not found.');
    const sheet = await this.readSheet(buffer, config, phonesTo251 === true);
    if (sheet.unsafe > 0) {
      throw new Error(`${sheet.unsafe} identifier(s) are too long to have been kept exactly by Excel.`);
    }
    return { fileName: String(fileName), config, ...sheet };
  }

  private async applyDataProvisioningUpload(change: PendingChangeRecord, data: any): Promise<void> {
    const { fileName, config, originalHeaders, rows, idColumnIndex } = await this.fileOf(data);
    const camelCaseHeaders = originalHeaders.map(toCamelCase);
    await this.store.storeUpload({
      configId: config.id,
      fileName,
      uploadedBy: await this.staff.displayName(change.createdById),
      purpose: 'DATA',
      idKey: camelCaseHeaders[idColumnIndex]!,
      rows: rows.map((row) => rowObject(camelCaseHeaders, row)),
    });
  }

  private async applyEligibilityList(change: PendingChangeRecord, data: any): Promise<void> {
    const { productId } = data.created;
    const { fileName, config, originalHeaders, rows, idColumnIndex, idColumnName } =
      await this.fileOf(data);
    const borrowerIds = identifierValues(rows, idColumnIndex);
    if (borrowerIds.length === 0) throw new Error('No identifiers found in the uploaded file.');

    const newUpload = await this.store.storeUpload({
      configId: config.id,
      fileName,
      uploadedBy: await this.staff.displayName(change.createdById),
      purpose: 'ELIGIBILITY',
      idKey: originalHeaders[idColumnIndex]!,
      rows: rows.map((row) => rowObject(originalHeaders, row)),
    });
    // The product's eligibility points at the new list.
    await this.store.setProductEligibility(
      productId,
      newUpload.id,
      eligibilityFilterFor(idColumnName, borrowerIds),
    );
  }
}
