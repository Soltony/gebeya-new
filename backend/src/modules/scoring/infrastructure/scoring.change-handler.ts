/* Payloads and uploaded rows are free-form JSON (ported as-is). */
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type {
  ChangeHandler,
  PendingChangeRecord,
} from '#modules/change-requests/application/change-request.ports.js';
import { badRequest } from '#modules/gebeya-core/application/gebeya-error.js';
import {
  SPREADSHEET_READER,
  type SpreadsheetReader,
} from '#modules/gebeya-core/application/spreadsheet.port.js';
import { MAX_UPLOAD_FILE_SIZE, toCamelCase } from '../domain/data-upload.js';

/**
 * Maker–checker for the scoring engine: data provisioning configs, provisioning
 * uploads, product eligibility lists and scoring rules with their history.
 * Behaviour moved unchanged from gebeya/src/app/api/approvals.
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
  ) {}

  /** Uploads submitted for approval must carry a readable Excel file of at most 10 MB. */
  async onSubmit(change: { entityType: string; payload: string }): Promise<void> {
    if (change.entityType !== 'DataProvisioningUpload' && change.entityType !== 'EligibilityList') {
      return;
    }
    const refuse = () => badRequest('File upload failed. Please try again.');
    let created: any;
    try {
      created = (JSON.parse(change.payload) as { created?: any })?.created;
    } catch {
      throw refuse();
    }
    const fileContent = created?.fileContent;
    const fileName = created?.fileName;
    if (!fileContent || !fileName) throw refuse();
    const buffer = Buffer.from(String(fileContent), 'base64');
    if (buffer.length > MAX_UPLOAD_FILE_SIZE) throw refuse();
    if (!/\.(xlsx|xls)$/i.test(String(fileName))) throw refuse();
    try {
      await this.sheets.readFirstSheet(buffer);
    } catch {
      throw refuse();
    }
  }

  async apply(change: PendingChangeRecord): Promise<void> {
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
        return;
      case 'DataProvisioningConfig':
        if (changeType === 'UPDATE') {
          await prisma.dataProvisioningConfig.update({
            where: { id: entityId },
            data: { name: data.updated.name, columns: JSON.stringify(data.updated.columns) },
          });
        } else if (changeType === 'CREATE') {
          await prisma.dataProvisioningConfig.create({
            data: {
              ...data.created,
              providerId: data.created.providerId,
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
      case 'ScoringRules':
        await prisma.$transaction(async (tx) => {
          const historyRecord = await tx.scoringConfigurationHistory.create({
            data: { providerId: entityId, parameters: JSON.stringify(data.updated) },
          });
          if (data.appliedProductIds && data.appliedProductIds.length > 0) {
            await tx.scoringConfigurationProduct.createMany({
              data: data.appliedProductIds.map((productId: string) => ({
                configId: historyRecord.id,
                productId,
                assignedBy: change.createdById,
              })),
            });
          }
          await tx.scoringParameter.deleteMany({ where: { providerId: entityId } });
          for (const param of data.updated) {
            await tx.scoringParameter.create({
              data: {
                providerId: entityId,
                name: param.name,
                weight: param.weight,
                rules: {
                  create: param.rules.map((rule: any) => ({
                    field: rule.field,
                    condition: rule.condition,
                    value: String(rule.value),
                    score: rule.score,
                  })),
                },
              },
            });
          }
        });
        return;
      default:
        throw new Error(`Unsupported entity type: ${change.entityType}`);
    }
  }

  /** The first worksheet as a grid (rows of cells, worksheet column count wide). */
  private async grid(buffer: Buffer): Promise<any[][]> {
    const sheet = await this.sheets.readFirstSheet(buffer);
    return sheet ? sheet.rows.map((r) => r.cells) : [];
  }

  private async applyDataProvisioningUpload(change: PendingChangeRecord, data: any): Promise<void> {
    const prisma = this.db.client;
    const { fileContent, fileName, configId } = data.created;
    if (!fileContent) throw new Error('File upload failed. Please try again.');
    const buffer = Buffer.from(fileContent, 'base64');
    if (buffer.length > MAX_UPLOAD_FILE_SIZE) throw new Error('File upload failed. Please try again.');

    const config = await prisma.dataProvisioningConfig.findUnique({ where: { id: configId } });
    if (!config) throw new Error('Data Provisioning Config not found.');

    const jsonData = await this.grid(buffer);
    const originalHeaders = jsonData.length > 0 ? jsonData[0]!.map((h) => String(h)) : [];
    const camelCaseHeaders = originalHeaders.map(toCamelCase);
    const rows = jsonData.length > 1 ? jsonData.slice(1) : [];

    const idColumnConfig = JSON.parse(config.columns).find((c: any) => c.isIdentifier);
    if (!idColumnConfig) throw new Error('No identifier column found in config');
    const idColumnCamelCase = toCamelCase(idColumnConfig.name);

    // The upload record first, outside the batched transactions.
    const newUpload = await prisma.dataProvisioningUpload.create({
      data: { configId, fileName, rowCount: rows.length, uploadedBy: change.createdById },
    });

    // Rows in batches of 100 so each transaction stays within its timeout.
    const BATCH_SIZE = 100;
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const batch = rows.slice(i, i + BATCH_SIZE);
      await prisma.$transaction(
        async (tx) => {
          for (const row of batch) {
            const newRowData: { [key: string]: any } = {};
            camelCaseHeaders.forEach((header, index) => {
              newRowData[header] = row[index];
            });
            const borrowerId = String(newRowData[idColumnCamelCase]);
            if (!borrowerId || borrowerId.trim() === '') continue;
            await tx.borrower.upsert({ where: { id: borrowerId }, update: {}, create: { id: borrowerId } });
            const compoundId = { borrowerId, configId, uploadId: newUpload.id };
            const existingData = await tx.provisionedData.findUnique({
              where: { borrowerId_configId_uploadId: compoundId },
            });
            let mergedData = newRowData;
            if (existingData?.data) {
              mergedData = { ...JSON.parse(existingData.data), ...newRowData };
            }
            await tx.provisionedData.upsert({
              where: { borrowerId_configId_uploadId: compoundId },
              update: { data: JSON.stringify(mergedData) },
              create: { ...compoundId, data: JSON.stringify(mergedData) },
            });
          }
        },
        { maxWait: 60000, timeout: 120000 },
      );
    }
  }

  private async applyEligibilityList(change: PendingChangeRecord, data: any): Promise<void> {
    const prisma = this.db.client;
    const { productId, fileContent, configId, fileName } = data.created;
    if (!fileContent) throw new Error('File upload failed. Please try again.');
    const buffer = Buffer.from(fileContent, 'base64');
    if (buffer.length > MAX_UPLOAD_FILE_SIZE) throw new Error('File upload failed. Please try again.');

    const config = await prisma.dataProvisioningConfig.findUnique({ where: { id: configId } });
    if (!config) throw new Error('Data Provisioning Config not found.');

    const jsonData = await this.grid(buffer);
    const originalHeaders = jsonData.length > 0 ? jsonData[0]!.map((h) => String(h)) : [];
    const rows = jsonData.length > 1 ? jsonData.slice(1) : [];

    const idColumnConfig = JSON.parse(config.columns).find((c: any) => c.isIdentifier);
    if (!idColumnConfig) throw new Error('No identifier column found in config');
    const idColumnName = idColumnConfig.name;
    const idColumnIndex = originalHeaders.findIndex((h) => h === idColumnName);
    if (idColumnIndex === -1) {
      throw new Error(`Identifier column "${idColumnName}" not found in uploaded file.`);
    }
    const borrowerIds = rows.map((row) => String(row[idColumnIndex]).trim()).filter(Boolean);
    if (borrowerIds.length === 0) throw new Error('No identifiers found in the uploaded file.');
    const filterObject = JSON.stringify({ [idColumnName]: borrowerIds.join(',') });

    const newUpload = await prisma.dataProvisioningUpload.create({
      data: { configId, fileName, rowCount: rows.length, uploadedBy: change.createdById },
    });

    const BATCH_SIZE = 100;
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const batch = rows.slice(i, i + BATCH_SIZE);
      await prisma.$transaction(
        async (tx) => {
          for (const row of batch) {
            const rowData: { [key: string]: any } = {};
            originalHeaders.forEach((header, index) => {
              rowData[header] = row[index];
            });
            const borrowerId = String(rowData[idColumnName]);
            if (!borrowerId || borrowerId.trim() === '') continue;
            await tx.borrower.upsert({ where: { id: borrowerId }, update: {}, create: { id: borrowerId } });
            await tx.provisionedData.upsert({
              where: { borrowerId_configId_uploadId: { borrowerId, configId, uploadId: newUpload.id } },
              update: { data: JSON.stringify(rowData) },
              create: { borrowerId, configId, uploadId: newUpload.id, data: JSON.stringify(rowData) },
            });
          }
        },
        { maxWait: 60000, timeout: 120000 },
      );
    }

    // The product's eligibility points at the new list (separate write).
    await prisma.loanProduct.update({
      where: { id: productId },
      data: {
        dataProvisioningEnabled: true,
        eligibilityUploadId: newUpload.id,
        eligibilityFilter: filterObject,
      },
    });
  }
}
