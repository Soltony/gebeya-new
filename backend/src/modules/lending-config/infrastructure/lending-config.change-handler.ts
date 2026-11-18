/* Payloads are free-form JSON (ported as-is). */
import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type {
  ChangeActorContext,
  ChangeHandler,
  PendingChangeRecord,
} from '#modules/change-requests/application/change-request.ports.js';
import { originalStatusOf } from '#modules/change-requests/domain/change-payload.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import { badRequest, conflict, forbidden, notFound } from '#modules/gebeya-core/application/gebeya-error.js';
import { validateIconValue } from '#modules/gebeya-core/infrastructure/validators.js';
import { DEFAULT_LEDGER_ACCOUNTS } from '../domain/provider-defaults.js';
import { checkTaxFields, taxFieldsOf } from '../application/tax-change.js';
import { loanAmountRangeProblem, rangeAfterChange } from '../application/product-amounts.js';
import { nplThresholdProblem } from '../domain/npl-threshold.js';

type ChangePayload = { original?: any; created?: any; updated?: any };

function parsePayload(payload: string): ChangePayload {
  try {
    const data: unknown = JSON.parse(payload);
    return data && typeof data === 'object' ? (data as ChangePayload) : {};
  } catch {
    return {};
  }
}

/** A tax as the Tax table holds it, and as the tax screen sends it in `original`. */
const TAX_COLUMNS = {
  id: true,
  name: true,
  rate: true,
  appliedTo: true,
  isInclusive: true,
  status: true,
} as const;

type StoredTax = { id: string; name: string | null; rate: number; appliedTo: string; isInclusive: boolean; status: string };

/** A JSON list of loan components, compared as a set (its order means nothing). */
function componentSet(value: unknown): string {
  if (typeof value !== 'string') return JSON.stringify(value ?? null);
  try {
    const list: unknown = JSON.parse(value);
    if (Array.isArray(list) && list.every((item) => typeof item === 'string')) {
      return JSON.stringify([...new Set(list)].sort());
    }
  } catch {
    /* compared as written */
  }
  return value;
}

/** The fields of the maker's `original` that disagree with the tax as stored. */
function staleTaxFields(sent: unknown, stored: StoredTax): string[] {
  if (!sent || typeof sent !== 'object') return [];
  const claimed = sent as Record<string, unknown>;
  return (Object.keys(TAX_COLUMNS) as (keyof StoredTax)[]).filter((field) => {
    if (!(field in claimed)) return false;
    return field === 'appliedTo'
      ? componentSet(claimed[field]) !== componentSet(stored[field])
      : (claimed[field] ?? null) !== (stored[field] ?? null);
  });
}

/**
 * Maker–checker for lending configuration: providers (with their ledger and the
 * ExternalCustomerInfo data type), products (terms frozen while loans are
 * unpaid), loan cycles, terms and conditions, tax and delivery agreements.
 */

@Injectable()
export class LendingConfigChangeHandler implements ChangeHandler {
  readonly entityTypes = ['LoanProvider','LoanProduct','LoanCycleConfig','TermsAndConditions','Tax','DeliveryAgreementTemplate'] as const;

  private readonly logger = new Logger('LendingConfigChanges');

  constructor(private readonly db: PrismaService) {}

  /**
   * Staff tied to a loan provider request changes to their own provider's
   * configuration only, and none to the bank-wide tax: checked before the entity
   * is put in its pending state (an update request disables a product at once).
   */
  async assertProviderScope(
    change: { entityType: string; entityId?: string | null; changeType: string; payload?: string },
    actor: GebeyaActor,
  ): Promise<void> {
    const own = actor.isSuperAdmin ? null : actor.loanProviderId;
    if (!own) return;
    const data = parsePayload(change.payload ?? '');
    const created = data.created ?? {};
    const updated = data.updated ?? {};
    const productProvider = async (id: string | null | undefined) =>
      id
        ? ((await this.db.db.loanProduct.findUnique({ where: { id }, select: { providerId: true } }))
            ?.providerId ?? null)
        : null;
    const touched: Array<string | null | undefined> = [];
    switch (change.entityType) {
      case 'LoanProvider':
        if (change.changeType === 'CREATE') throw forbidden('Only bank staff can add a loan provider.');
        touched.push(change.entityId);
        break;
      case 'LoanProduct':
        if (change.changeType === 'CREATE') {
          touched.push(created.providerId);
        } else {
          touched.push(await productProvider(change.entityId));
          if (updated.providerId !== undefined) touched.push(updated.providerId);
        }
        break;
      case 'LoanCycleConfig':
        touched.push(await productProvider(change.entityId));
        break;
      case 'TermsAndConditions':
      case 'DeliveryAgreementTemplate':
        touched.push(updated.providerId ?? created.providerId);
        break;
      case 'Tax':
        throw forbidden('Tax is set for the whole bank: only bank staff can change it.');
      default:
        return;
    }
    if (touched.some((providerId) => providerId !== own)) {
      throw forbidden('You can only change your own provider.');
    }
  }

  /**
   * A tax change as the server queues it, rebuilt from what it checked: the new
   * fields (rate 0–100 %, known components) and, for an update or deletion, the
   * tax as stored. The checker is shown, and a rejection restores, the tax as it
   * is, never as the maker's browser described it. An update whose `original`
   * disagrees with the stored tax comes from a stale page, or was edited on the
   * way: refused, to be submitted again from a fresh page.
   */
  private async taxPayload(change: {
    entityId?: string | null;
    changeType: string;
    payload?: string;
  }): Promise<string> {
    const data = parsePayload(change.payload ?? '');
    let fields = {};
    if (change.changeType === 'CREATE' || change.changeType === 'UPDATE') {
      const check = checkTaxFields(taxFieldsOf(change.changeType, data));
      if (!check.ok) throw badRequest(check.message);
      fields = check.fields;
    }
    if (change.changeType === 'CREATE') {
      return JSON.stringify({ original: null, updated: null, created: { ...fields, status: 'ACTIVE' } });
    }
    if (!change.entityId) throw badRequest('Name the tax to change.');
    const stored = await this.db.db.tax.findUnique({
      where: { id: change.entityId },
      select: TAX_COLUMNS,
    });
    if (!stored) throw notFound('Tax not found.');
    if (change.changeType !== 'UPDATE') {
      return JSON.stringify({ original: stored, statusBeforeChange: stored.status });
    }
    const stale = staleTaxFields(data.original, stored);
    if (stale.length) {
      throw conflict(
        `This tax has changed since the page was loaded (${stale.join(', ')}). Reload the page and submit the change again.`,
      );
    }
    return JSON.stringify({
      original: stored,
      updated: { id: stored.id, ...fields, status: 'ACTIVE' },
      created: null,
      statusBeforeChange: stored.status,
    });
  }

  /**
   * A provider or product update/deletion, with the status the entity has now
   * (`statusBeforeChange`): what a rejection restores, never a status named in
   * the maker's payload. The rest of the payload is kept as sent.
   */
  private async withStatusBeforeChange(change: {
    entityType: string;
    entityId?: string | null;
    changeType: string;
    payload?: string;
  }): Promise<string | undefined> {
    const { entityType, entityId, changeType } = change;
    if (entityType !== 'LoanProvider' && entityType !== 'LoanProduct') return undefined;
    if (changeType !== 'UPDATE' && changeType !== 'DELETE') return undefined;
    if (!entityId) throw badRequest('Name the record to change.');
    const query = { where: { id: entityId }, select: { status: true } };
    const stored =
      entityType === 'LoanProvider'
        ? await this.db.db.loanProvider.findUnique(query)
        : await this.db.db.loanProduct.findUnique(query);
    if (!stored) {
      throw notFound(entityType === 'LoanProvider' ? 'Loan provider not found.' : 'Loan product not found.');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(change.payload ?? '');
    } catch {
      parsed = undefined;
    }
    const readable = !!parsed && typeof parsed === 'object' && !Array.isArray(parsed);
    if (!readable && changeType === 'UPDATE') throw badRequest('The change could not be read.');
    const data = readable ? (parsed as Record<string, unknown>) : {};
    return JSON.stringify({ ...data, statusBeforeChange: stored.status });
  }

  /**
   * A provider's or product's icon is a built-in icon's name or an uploaded
   * image whose content is checked (validateIconValue). One that is already
   * stored is left alone, so an older icon does not block other edits.
   */
  private async checkIconChange(change: {
    entityType: string;
    entityId?: string | null;
    changeType: string;
    payload?: string;
  }): Promise<void> {
    if (change.changeType !== 'CREATE' && change.changeType !== 'UPDATE') return;
    const data = parsePayload(change.payload ?? '');
    const icon: unknown = (change.changeType === 'CREATE' ? data.created : data.updated)?.icon;
    if (icon === undefined || icon === null || icon === '') return;
    if (change.changeType === 'UPDATE' && change.entityId) {
      const where = { where: { id: change.entityId }, select: { icon: true } };
      const stored =
        change.entityType === 'LoanProvider'
          ? await this.db.db.loanProvider.findUnique(where)
          : await this.db.db.loanProduct.findUnique(where);
      if (stored?.icon === icon) return;
    }
    const error = validateIconValue(icon);
    if (error) throw badRequest(error);
  }

  /**
   * What is wrong with the amount range a product change leaves the product
   * with (a minimum above the maximum, a negative amount), or null. An update
   * that leaves an amount out keeps the stored one; one that leaves the range
   * as stored is not refused for it (a product saved before this check can
   * still be disabled or have its fees changed).
   */
  private async loanAmountProblem(
    changeType: string,
    entityId: string | null | undefined,
    data: ChangePayload,
  ): Promise<string | null> {
    if (changeType !== 'CREATE' && changeType !== 'UPDATE') return null;
    const fields: Record<string, unknown> | undefined =
      changeType === 'CREATE' ? data.created : data.updated;
    const stored =
      changeType === 'UPDATE' && entityId
        ? await this.db.db.loanProduct.findUnique({
            where: { id: entityId },
            select: { minLoan: true, maxLoan: true },
          })
        : null;
    const { minLoan, maxLoan } = rangeAfterChange(fields, stored);
    if (stored && minLoan === stored.minLoan && maxLoan === stored.maxLoan) return null;
    return loanAmountRangeProblem(minLoan, maxLoan);
  }

  /**
   * What is wrong with the NPL threshold a provider change sets (0 or more
   * whole days), or null. One an update leaves as stored is not refused for it.
   */
  private async nplThresholdChangeProblem(
    changeType: string,
    entityId: string | null | undefined,
    data: ChangePayload,
  ): Promise<string | null> {
    if (changeType !== 'CREATE' && changeType !== 'UPDATE') return null;
    const fields: Record<string, unknown> | undefined =
      changeType === 'CREATE' ? data.created : data.updated;
    if (!fields || fields.nplThresholdDays === undefined) return null;
    if (changeType === 'UPDATE' && entityId) {
      const stored = await this.db.db.loanProvider.findUnique({
        where: { id: entityId },
        select: { nplThresholdDays: true },
      });
      if (stored?.nplThresholdDays === fields.nplThresholdDays) return null;
    }
    return nplThresholdProblem(fields.nplThresholdDays);
  }

  /**
   * Checks a submitted change; an update/delete puts the entity in its pending
   * state while the change waits. Returns the payload to queue when the server
   * rebuilt it: a tax change entirely (taxPayload), a provider's or product's
   * with its current status (withStatusBeforeChange), read before the pending
   * state replaces it.
   */
  async onSubmit(
    change: { entityType: string; entityId?: string | null; changeType: string; payload?: string },
    actor?: GebeyaActor,
  ): Promise<string | undefined> {
    if (actor) await this.assertProviderScope(change, actor);
    if (change.entityType === 'LoanProvider' || change.entityType === 'LoanProduct') {
      await this.checkIconChange(change);
    }
    if (change.entityType === 'LoanProduct') {
      const problem = await this.loanAmountProblem(
        change.changeType,
        change.entityId,
        parsePayload(change.payload ?? ''),
      );
      if (problem) throw badRequest(problem);
    }
    if (change.entityType === 'LoanProvider') {
      const problem = await this.nplThresholdChangeProblem(
        change.changeType,
        change.entityId,
        parsePayload(change.payload ?? ''),
      );
      if (problem) throw badRequest(problem);
    }
    const payload =
      change.entityType === 'Tax'
        ? await this.taxPayload(change)
        : await this.withStatusBeforeChange(change);
    const { entityType, entityId, changeType } = change;
    if (!entityId || (changeType !== 'UPDATE' && changeType !== 'DELETE')) return payload;
    const db = this.db.db;
    if (entityType === 'LoanProvider') {
      await db.loanProvider.update({ where: { id: entityId }, data: { status: 'PENDING_APPROVAL' } });
    } else if (entityType === 'LoanProduct') {
      await db.loanProduct.update({ where: { id: entityId }, data: { status: 'Disabled' } });
    } else if (entityType === 'Tax') {
      await db.tax.update({ where: { id: entityId }, data: { status: 'PENDING_APPROVAL' } });
    }
    return payload;
  }

  /** A rejected update/delete restores the entity's original status. */
  async onReject(change: PendingChangeRecord): Promise<void> {
    const entityId = change.entityId;
    if (!entityId || change.changeType === 'CREATE') return;
    const originalStatus = originalStatusOf(change.payload);
    const db = this.db.db;
    if (change.entityType === 'LoanProvider') {
      await db.loanProvider.update({ where: { id: entityId }, data: { status: originalStatus || 'Active' } });
    } else if (change.entityType === 'LoanProduct') {
      await db.loanProduct.update({ where: { id: entityId }, data: { status: originalStatus || 'Active' } });
    } else if (change.entityType === 'Tax') {
      await db.tax.update({ where: { id: entityId }, data: { status: originalStatus || 'ACTIVE' } });
    }
  }

  /** Applies an approved change (bodies moved unchanged from gebeya/src/app/api/approvals). */
  async apply(change: PendingChangeRecord, context: ChangeActorContext): Promise<void> {
    const prisma = this.db.client;
    const { changeType, payload } = change;
    const entityId = change.entityId as string;
    const data = JSON.parse(payload);
    const defaultLedgerAccounts = DEFAULT_LEDGER_ACCOUNTS;
    const console = { warn: (message: string) => this.logger.warn(message) };
    void context;
    switch (change.entityType) {
      case 'LoanProvider': {
        // Checked again: a change queued before the check existed may break it.
        const thresholdProblem = await this.nplThresholdChangeProblem(changeType, entityId, data);
        if (thresholdProblem) {
          throw badRequest(`${thresholdProblem} Reject this change; the maker can submit a corrected one.`);
        }
        if (changeType === "UPDATE") {
          const {
            id,
            products,
            dataProvisioningConfigs,
            termsAndConditions,
            ledgerAccounts,
            ...providerData
          } = data.updated;

          // Remove nested relation arrays or other non-scalar fields before updating
          const updateData: any = { ...providerData, status: "Active" };
          for (const k of Object.keys(updateData)) {
            if (Array.isArray(updateData[k])) {
              delete updateData[k];
            }
          }

          await prisma.loanProvider.update({
            where: { id: entityId },
            data: updateData,
          });
        } else if (changeType === "CREATE") {
          await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            const providerToCreate = {
              ...data.created,
              initialBalance: data.created.startingCapital,
              status: "Active",
            };
            const newProvider = await tx.loanProvider.create({
              data: providerToCreate,
            });

            const accountsToCreate = defaultLedgerAccounts.map((acc) => ({
              ...acc,
              providerId: newProvider.id,
            }));

            await tx.ledgerAccount.createMany({
              data: accountsToCreate,
            });

            const desiredColumns = [
              {
                id: "col-ext-0",
                name: "AccountNumber",
                type: "string",
                isIdentifier: true,
                options: [],
              },
              {
                id: "col-ext-1",
                name: "AccountOpeningDate",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-2",
                name: "CustomerName",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-3",
                name: "Country",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-4",
                name: "Street",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-5",
                name: "City",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-6",
                name: "Nationality",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-7",
                name: "Residence",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-8",
                name: "NationalId",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-9",
                name: "ResidenceRegion",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-10",
                name: "Gender",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-11",
                name: "DateOfBirth",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-12",
                name: "MaritalStatus",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-13",
                name: "Occupation",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-14",
                name: "EmployersName",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-15",
                name: "NetMonthlyIncome",
                type: "number",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-16",
                name: "Woreda",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-17",
                name: "MotherName",
                type: "string",
                isIdentifier: false,
                options: [],
              },
              {
                id: "col-ext-18",
                name: "SubCity",
                type: "string",
                isIdentifier: false,
                options: [],
              },
            ];

            try {
              await tx.dataProvisioningConfig.create({
                data: {
                  providerId: newProvider.id,
                  name: "ExternalCustomerInfo",
                  columns: JSON.stringify(desiredColumns),
                },
              });
            } catch (e) {
              // ignore create conflicts
            }

            return newProvider;
          });
        } else if (changeType === "DELETE") {
          const productCount = await prisma.loanProduct.count({
            where: { providerId: entityId },
          });
          if (productCount > 0) {
            throw new Error(
              "Cannot delete provider with associated products. Remove or reassign products before approving deletion."
            );
          }

          // Remove any DataProvisioningConfig and its dependent rows for this provider
          await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            const configs = await tx.dataProvisioningConfig.findMany({
              where: { providerId: entityId },
              select: { id: true },
            });
            const configIds = configs.map((c) => c.id);

            if (configIds.length > 0) {
              await tx.loanProduct.updateMany({
                where: { dataProvisioningConfigId: { in: configIds } },
                data: {
                  dataProvisioningConfigId: null,
                  eligibilityUploadId: null,
                  eligibilityFilter: null,
                },
              });

              await tx.provisionedData.deleteMany({
                where: { configId: { in: configIds } },
              });
              await tx.dataProvisioningUpload.deleteMany({
                where: { configId: { in: configIds } },
              });
              await tx.dataProvisioningConfig.deleteMany({
                where: { id: { in: configIds } },
              });
            }

            await tx.loanProvider.delete({ where: { id: entityId } });
          });
        }
        return;
      }
      case 'LoanProduct': {
        // Checked again: a change queued before the check existed may break it.
        const amountProblem = await this.loanAmountProblem(changeType, entityId, data);
        if (amountProblem) {
          throw badRequest(`${amountProblem} Reject this change; the maker can submit a corrected one.`);
        }
        if (changeType === "UPDATE") {
          const activeLoanCount = await prisma.loan.count({
            where: {
              productId: entityId,
              repaymentStatus: "Unpaid",
            },
          });

          // Fields that are safe to update even with active loans.
          // These don't change the terms of existing loan contracts.
          const safeFieldsWithActiveLoans = new Set([
            "salaryAdvanceMappings", // Just controls who can apply for NEW loans
            "status",                // Enable/disable product for new applications
            "eligibilityFilter",     // Controls eligibility for NEW loans
            "eligibilityUploadId",   // Related to eligibility for NEW loans
            "dataProvisioningEnabled", // Data provisioning settings
            "dataProvisioningConfigId",
          ]);

          const { loanAmountTiers, eligibilityUpload, ...restOfUpdateData } =
            data.updated;
          const originalData = data.original || {};

          // Determine which fields actually changed by comparing original vs updated
          const actuallyChangedFields: string[] = [];
          for (const key of Object.keys(restOfUpdateData)) {
            if (key === 'id') continue;
            const oldVal = JSON.stringify(originalData[key] ?? null);
            const newVal = JSON.stringify(restOfUpdateData[key] ?? null);
            if (oldVal !== newVal) {
              actuallyChangedFields.push(key);
            }
          }

          const hasUnsafeChanges = actuallyChangedFields.some(field => !safeFieldsWithActiveLoans.has(field));

          if (activeLoanCount > 0 && hasUnsafeChanges) {
            const unsafeFields = actuallyChangedFields.filter(f => !safeFieldsWithActiveLoans.has(f));
            throw new Error(
              `Cannot approve edits to this loan product because it has active loans (${activeLoanCount}). ` +
                `The following fields cannot be changed: ${unsafeFields.join(', ')}. ` +
                "Create a new product/version for new terms to preserve contract integrity. " +
                "Note: You can still update salary mappings, eligibility filters, and product status."
            );
          }

          // Keep product disabled even after an approved update per requested policy
          const updateData = { ...restOfUpdateData, status: "Disabled" };

          if (
            updateData.serviceFee &&
            typeof updateData.serviceFee === "object"
          ) {
            updateData.serviceFee = JSON.stringify(updateData.serviceFee);
          }
          if (updateData.dailyFee && typeof updateData.dailyFee === "object") {
            updateData.dailyFee = JSON.stringify(updateData.dailyFee);
          }
          if (updateData.penaltyRules && Array.isArray(updateData.penaltyRules)) {
            updateData.penaltyRules = JSON.stringify(updateData.penaltyRules);
          }

          // Convert any relation-id scalars (fields ending with 'Id') into
          // nested relation updates that Prisma expects (connect/disconnect).
          for (const key of Object.keys(updateData)) {
            if (key === "id") continue;
            if (key.endsWith("Id")) {
              const relName = key.substring(0, key.length - 2);
              const relVal = updateData[key];
              if (relVal === null || relVal === undefined) {
                updateData[relName] = { disconnect: true };
              } else {
                updateData[relName] = { connect: { id: relVal } };
              }
              delete updateData[key];
            }
          }

          // Sanitize update data: only include allowed scalar fields and known
          // nested relation keys for LoanProduct. This prevents accidental
          // unknown-argument errors when the change payload contains newer
          // fields that aren't present in the current Prisma model (e.g.
          // `penaltyPerInstallment`).
          const allowedScalars = new Set([
            "name",
            "description",
            "icon",
            "minLoan",
            "maxLoan",
            "isSalaryAdvance",
            "advancePercent",
            "salaryAdvanceMappings",
            "duration",
            "installments",
            "repaymentIntervalDays",
            "status",
            "allowConcurrentLoans",
            "serviceFee",
            "serviceFeeEnabled",
            "dailyFee",
            "dailyFeeEnabled",
            "penaltyRules",
            "penaltyRulesEnabled",
            "dataProvisioningEnabled",
            "eligibilityFilter",
            "penaltyPerInstallment",
          ]);

          const allowedRelations = new Set([
            "provider",
            "dataProvisioningConfig",
            "loanCycleConfig",
            "eligibilityUpload",
            "loans",
            "loanAmountTiers",
            "scoringConfiguration",
            "loanApplications",
            "requiredDocuments",
          ]);

          const sanitizedData: any = {};
          for (const [k, v] of Object.entries(updateData)) {
            if (allowedScalars.has(k) || allowedRelations.has(k)) {
              sanitizedData[k] = v;
            } else {
              // Skip unknown fields (they may belong to a newer schema).
              // Keep a lightweight server-side log for debugging.
              console.warn(
                `[approvals] skipping unknown field on LoanProduct.update: ${k}`
              );
            }
          }

          // Replace updateData with the sanitized object used for Prisma update.
          const finalUpdateData = sanitizedData;

          await prisma.$transaction(async (tx) => {
            await tx.loanProduct.update({
              where: { id: entityId },
              data: finalUpdateData,
            });

            await tx.loanAmountTier.deleteMany({
              where: { productId: entityId },
            });
            if (
              loanAmountTiers &&
              Array.isArray(loanAmountTiers) &&
              loanAmountTiers.length > 0
            ) {
              await tx.loanAmountTier.createMany({
                data: loanAmountTiers.map((tier: any) => ({
                  productId: entityId,
                  fromScore: parseInt(String(tier.fromScore), 10),
                  toScore: parseInt(String(tier.toScore), 10),
                  loanAmount: parseInt(String(tier.loanAmount), 10),
                })),
              });
            }
          });
        } else if (changeType === "CREATE") {
          const productToCreate = {
            ...data.created,
            status: "Disabled",
            serviceFee: JSON.stringify(
              data.created.serviceFee || { type: "percentage", value: 0 }
            ),
            dailyFee: JSON.stringify(
              data.created.dailyFee || {
                type: "percentage",
                value: 0,
                calculationBase: "principal",
              }
            ),
            penaltyRules: JSON.stringify(data.created.penaltyRules || []),
          };
          await prisma.loanProduct.create({
            data: productToCreate,
          });
        } else if (changeType === "DELETE") {
          await prisma.loanProduct.delete({ where: { id: entityId } });
        }
        return;
      }
      case 'LoanCycleConfig': {
        if (changeType === "UPDATE") {
          const prodId = entityId;
          const updated = data.updated || {};
          await prisma.loanCycleConfig.updateMany({
            where: { productId: prodId },
            data: {
              metric: updated.metric,
              enabled:
                typeof updated.enabled === "boolean" ? updated.enabled : true,
              cycleRanges: updated.cycleRanges
                ? JSON.stringify(updated.cycleRanges)
                : undefined,
              grades: updated.grades ? JSON.stringify(updated.grades) : undefined,
            },
          });
        } else if (changeType === "CREATE") {
          const prodId = entityId;
          const created = data.created || {};
          await prisma.loanCycleConfig.create({
            data: {
              productId: prodId as string,
              metric: created.metric,
              enabled:
                typeof created.enabled === "boolean" ? created.enabled : true,
              cycleRanges: created.cycleRanges
                ? JSON.stringify(created.cycleRanges)
                : JSON.stringify([]),
              grades: created.grades
                ? JSON.stringify(created.grades)
                : JSON.stringify([]),
            },
          });
        } else if (changeType === "DELETE") {
          await prisma.loanCycleConfig.deleteMany({
            where: { productId: entityId },
          });
        }
        return;
      }
      case 'TermsAndConditions': {
        await prisma.$transaction(async (tx) => {
          const { providerId, content } = data.updated;
          await tx.termsAndConditions.updateMany({
            where: { providerId },
            data: { isActive: false },
          });

          const latestVersion = await tx.termsAndConditions.findFirst({
            where: { providerId },
            orderBy: { version: "desc" },
          });
          const newVersionNumber = (latestVersion?.version || 0) + 1;

          await tx.termsAndConditions.create({
            data: {
              providerId,
              content,
              version: newVersionNumber,
              isActive: true,
              publishedAt: new Date(),
            },
          });
        });
        return;
      }
      case 'Tax': {
        if (changeType === "UPDATE" || changeType === "CREATE") {
          // Checked again: a change queued before the rules existed may break them.
          // Only the tax's own fields are written (never ids or other keys).
          const check = checkTaxFields(taxFieldsOf(changeType, data));
          if (!check.ok) {
            throw badRequest(`${check.message} Reject this change; the maker can submit a corrected one.`);
          }
          if (changeType === "UPDATE") {
            await prisma.tax.update({
              where: { id: entityId },
              data: { ...check.fields, status: "ACTIVE" },
            });
          } else {
            await prisma.tax.create({ data: { ...check.fields, status: "ACTIVE" } });
          }
        } else if (changeType === "DELETE") {
          await prisma.tax.delete({ where: { id: entityId } });
        }
        return;
      }
      case 'DeliveryAgreementTemplate': {
        if (changeType === "CREATE") {
          const { providerId, content, version } = data.created;
          await prisma.$transaction(async (tx) => {
            // Deactivate all previous versions
            await tx.deliveryAgreementTemplate.updateMany({
              where: { providerId },
              data: { isActive: false },
            });
            // Create the new version as active
            await tx.deliveryAgreementTemplate.create({
              data: {
                providerId,
                content,
                version,
                isActive: true,
                publishedAt: new Date(),
              },
            });
          });
        }
        return;
      }
      default:
        throw new Error(`Unsupported entity type: ${change.entityType}`);
    }
  }
}
