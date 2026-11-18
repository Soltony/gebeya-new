/* Moved from gebeya/src/app/api/approvals/route.ts (see gebeya-core/infrastructure/script-deps.ts). */
import {
  after,
  NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import { FtConflictError } from '#modules/nib-push/infrastructure/scripts/push-payments.script.js';
import { pushPaymentsScript } from '#modules/nib-push/infrastructure/scripts/push-payments.script.js';
import { customerNotificationsScript } from '#modules/storefront/infrastructure/scripts/customer-notifications.script.js';
import { z, ZodError } from 'zod';
import {
  validationErrorResponse,
  handleApiError,
} from '#modules/gebeya-core/infrastructure/route-errors.js';
import ExcelJS from 'exceljs';
import { toCamelCase } from '#modules/loans/domain/scoring-rules.js';
import { type Prisma } from '#generated/prisma/client.js';
import {
  normalizeDiscountEndDate,
  normalizeDiscountStartDate,
  serializeTiers,
} from '#modules/marketplace/domain/discount-rules.js';
import { startOfDay } from 'date-fns';
import { bnplRepaymentScript } from '#modules/repayments/infrastructure/scripts/bnpl-repayment.script.js';
import { cbsNplScript } from '#modules/cbs-npl/infrastructure/scripts/cbs-npl.script.js';
import {
  isResolvablePendingPaymentStatus,
  RESOLVABLE_PENDING_PAYMENT_STATUSES,
} from '#modules/repayments/domain/pending-payment-status.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { conflict, notFound, refused } from '#modules/gebeya-core/application/gebeya-error.js';
import { merchantDuplicateError } from '#modules/marketplace/infrastructure/scripts/merchant-uniqueness.js';

const etb = (amount: number) =>
  `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`;

/** Told to the checker when a resolved payment is more than the loan (or installment) owes. */
function overpaymentMessage(amount: number, scope: 'installment' | 'loan', due: number): string {
  if (scope === 'loan' && due < 0.01) return alreadyPaidMessage(amount);
  return `The payment of ${etb(amount)} is more than the ${etb(due)} still due on this ${scope}. Nothing was recorded.`;
}

function alreadyPaidMessage(amount: number): string {
  return `This loan is already fully paid, so approving would record this ${etb(amount)} payment a second time. Nothing was recorded: reject this request.`;
}

const approvalSchema = z.object({
  changeId: z.string(),
  approved: z.boolean(),
  rejectionReason: z.string().optional(),
});

const defaultLedgerAccounts = [
  // Assets (Receivables)
  { name: 'Principal Receivable', type: 'Receivable', category: 'Principal' },
  { name: 'Interest Receivable', type: 'Receivable', category: 'Interest' },
  {
    name: 'Service Fee Receivable',
    type: 'Receivable',
    category: 'ServiceFee',
  },
  { name: 'Penalty Receivable', type: 'Receivable', category: 'Penalty' },
  { name: 'Tax Receivable', type: 'Receivable', category: 'Tax' },
  // Cash / Received
  { name: 'Principal Received', type: 'Received', category: 'Principal' },
  { name: 'Interest Received', type: 'Received', category: 'Interest' },
  { name: 'Service Fee Received', type: 'Received', category: 'ServiceFee' },
  { name: 'Penalty Received', type: 'Received', category: 'Penalty' },
  { name: 'Tax Received', type: 'Received', category: 'Tax' },
  // Income
  { name: 'Interest Income', type: 'Income', category: 'Interest' },
  { name: 'Service Fee Income', type: 'Income', category: 'ServiceFee' },
  { name: 'Penalty Income', type: 'Income', category: 'Penalty' },
];

const MAX_UPLOAD_FILE_SIZE = 10 * 1024 * 1024;

/**
 * The journal a loan was disbursed with: "Loan disbursement for …", or "BNPL
 * disbursement for …" for a marketplace order (as the transactions report reads them).
 */
const isDisbursementJournal = (description: string | null) =>
  /\b(loan|bnpl) disbursement\b/i.test(description ?? '');

/** applyChange of gebeya/src/app/api/approvals — what an approved PendingChange does, per entity type. */
export function approvalsApplyScript(deps: ScriptDeps) {
  const { prisma, createAuditLog, getAsOfDate, console, auditLog } = deps;
  const { resolvePushPaymentManually } = pushPaymentsScript(deps);
  const { notifyPaymentUpdate } = customerNotificationsScript(deps);
  const { applyBnplRepayment } = bnplRepaymentScript(deps);
  const { syncCbsDeletionForBorrower } = cbsNplScript(deps);
  // Server-side file size limit (10MB)

  async function applyDataProvisioningUpload(change: any, data: any) {
    const { fileContent, fileName, configId } = data.created;

    // Server-side file size validation
    if (!fileContent) {
      throw new Error('File upload failed. Please try again.');
    }
    const buffer = Buffer.from(fileContent, 'base64');
    if (buffer.length > MAX_UPLOAD_FILE_SIZE) {
      throw new Error('File upload failed. Please try again.');
    }

    const config = await prisma.dataProvisioningConfig.findUnique({
      where: { id: configId },
    });
    if (!config) throw new Error('Data Provisioning Config not found.');

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const worksheet = workbook.worksheets[0]!;

    const columnCount = worksheet.columnCount || 0;
    const jsonData: any[][] = [];
    worksheet.eachRow((row) => {
      const rowArr: any[] = [];
      for (let i = 1; i <= columnCount; i++) {
        rowArr.push(row.getCell(i).value);
      }
      jsonData.push(rowArr);
    });

    const originalHeaders = jsonData.length > 0 ? jsonData[0]!.map((h) => String(h)) : [];
    const camelCaseHeaders = originalHeaders.map(toCamelCase);
    const rows = jsonData.length > 1 ? jsonData.slice(1) : [];

    const idColumnConfig = JSON.parse(config.columns as string).find((c: any) => c.isIdentifier);
    if (!idColumnConfig) throw new Error('No identifier column found in config');
    const idColumnCamelCase = toCamelCase(idColumnConfig.name);

    // First, create the upload record outside of the batched transaction
    const newUpload = await prisma.dataProvisioningUpload.create({
      data: {
        configId: configId,
        fileName: fileName,
        rowCount: rows.length,
        uploadedBy: change.createdById,
      },
    });

    // Process rows in batches to avoid transaction timeout
    const BATCH_SIZE = 100;
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const batch = rows.slice(i, i + BATCH_SIZE);

      // Process each batch in a transaction with extended timeout
      await prisma.$transaction(
        async (tx) => {
          for (const row of batch) {
            const newRowData: { [key: string]: any } = {};
            camelCaseHeaders.forEach((header, index) => {
              newRowData[header] = row[index];
            });

            const borrowerId = String(newRowData[idColumnCamelCase]);
            if (!borrowerId || borrowerId.trim() === '') continue;

            await tx.borrower.upsert({
              where: { id: borrowerId },
              update: {},
              create: { id: borrowerId },
            });

            const compoundId = { borrowerId, configId, uploadId: newUpload.id };

            const existingData = await tx.provisionedData.findUnique({
              where: { borrowerId_configId_uploadId: compoundId },
            });

            let mergedData = newRowData;
            if (existingData?.data) {
              mergedData = {
                ...JSON.parse(existingData.data as string),
                ...newRowData,
              };
            }

            await tx.provisionedData.upsert({
              where: { borrowerId_configId_uploadId: compoundId },
              update: { data: JSON.stringify(mergedData) },
              create: { ...compoundId, data: JSON.stringify(mergedData) },
            });
          }
        },
        {
          maxWait: 60000, // 60 seconds max wait to acquire lock
          timeout: 120000, // 2 minutes timeout for each batch transaction
        },
      );
    }
  }

  async function applyEligibilityList(change: any, data: any) {
    const { productId, fileContent, configId, fileName } = data.created;

    // Server-side file size validation
    if (!fileContent) {
      throw new Error('File upload failed. Please try again.');
    }
    const buffer = Buffer.from(fileContent, 'base64');
    if (buffer.length > MAX_UPLOAD_FILE_SIZE) {
      throw new Error('File upload failed. Please try again.');
    }

    const config = await prisma.dataProvisioningConfig.findUnique({
      where: { id: configId },
    });
    if (!config) throw new Error('Data Provisioning Config not found.');

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const worksheet = workbook.worksheets[0]!;

    const columnCount = worksheet.columnCount || 0;
    const jsonData: any[][] = [];
    worksheet.eachRow((row) => {
      const rowArr: any[] = [];
      for (let i = 1; i <= columnCount; i++) {
        rowArr.push(row.getCell(i).value);
      }
      jsonData.push(rowArr);
    });

    const originalHeaders = jsonData.length > 0 ? jsonData[0]!.map((h) => String(h)) : [];
    const rows = jsonData.length > 1 ? jsonData.slice(1) : [];

    const idColumnConfig = JSON.parse(config.columns as string).find((c: any) => c.isIdentifier);
    if (!idColumnConfig) throw new Error('No identifier column found in config');

    const idColumnName = idColumnConfig.name;
    const idColumnIndex = originalHeaders.findIndex((h) => h === idColumnName);
    if (idColumnIndex === -1)
      throw new Error(`Identifier column "${idColumnName}" not found in uploaded file.`);

    const borrowerIds = rows.map((row) => String(row[idColumnIndex]).trim()).filter(Boolean);

    if (borrowerIds.length === 0) {
      throw new Error('No identifiers found in the uploaded file.');
    }

    const filterString = borrowerIds.join(',');
    const filterObject = JSON.stringify({ [idColumnName]: filterString });

    // Create upload record first (outside batched transactions)
    const newUpload = await prisma.dataProvisioningUpload.create({
      data: {
        configId: configId,
        fileName: fileName,
        rowCount: rows.length,
        uploadedBy: change.createdById,
      },
    });

    // Process rows in batches to avoid transaction timeout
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

            await tx.borrower.upsert({
              where: { id: borrowerId },
              update: {},
              create: { id: borrowerId },
            });

            await tx.provisionedData.upsert({
              where: {
                borrowerId_configId_uploadId: {
                  borrowerId,
                  configId,
                  uploadId: newUpload.id,
                },
              },
              update: { data: JSON.stringify(rowData) },
              create: {
                borrowerId,
                configId,
                uploadId: newUpload.id,
                data: JSON.stringify(rowData),
              },
            });
          }
        },
        {
          maxWait: 60000, // 60 seconds max wait to acquire lock
          timeout: 120000, // 2 minutes timeout for each batch transaction
        },
      );
    }

    // Update product with eligibility info (separate transaction)
    await prisma.loanProduct.update({
      where: { id: productId },
      data: {
        dataProvisioningEnabled: true,
        eligibilityUploadId: newUpload.id,
        eligibilityFilter: filterObject,
      },
    });
  }

  /**
   * Replace an item's option groups without destroying the rows that past
   * orders point at.
   *
   * Deleting and recreating them is not safe: ItemOptionGroup cascades into
   * ItemOptionValue, and OrderItemOptionSelection.optionValueId is a NoAction
   * foreign key, so any item that has ever been ordered with an option selected
   * makes the delete fail outright. It also mints fresh value ids on every
   * approval, orphaning the combination inventory rows keyed on them.
   *
   * Groups are matched by name and values by label, because the edit form
   * resubmits the attributes without their ids. An approval that leaves the
   * attributes alone therefore becomes a no-op. Anything genuinely removed is
   * deleted when nothing references it and archived otherwise.
   */
  async function reconcileItemOptionGroups(itemId: string, optionGroups: any[]) {
    const existingGroups = await prisma.itemOptionGroup.findMany({
      where: { itemId },
      include: { values: true },
    });

    // Local mirror of the groups so newly created ones take part in matching.
    const groups = existingGroups.map((g) => ({
      id: g.id,
      name: g.name,
      values: g.values.map((v) => ({
        id: v.id,
        label: v.label,
        priceDelta: v.priceDelta,
        status: v.status,
      })),
    }));

    const keptGroupIds = new Set<string>();
    const keptValueIds = new Set<string>();

    for (const g of optionGroups || []) {
      if (!g?.name) continue;

      let group = groups.find((eg) => eg.name === g.name && !keptGroupIds.has(eg.id));
      if (group) {
        await prisma.itemOptionGroup.update({
          where: { id: group.id },
          data: { status: 'ACTIVE' },
        });
      } else {
        const created = await prisma.itemOptionGroup.create({
          data: { itemId, name: g.name },
        });
        group = { id: created.id, name: created.name, values: [] };
        groups.push(group);
      }
      keptGroupIds.add(group.id);

      for (const v of g.values || []) {
        if (!v?.label) continue;
        const parsed = parseFloat(v.priceDelta ?? '0');
        const priceDelta = Number.isFinite(parsed) ? parsed : 0;

        const existingValue = group.values.find(
          (ev) => ev.label === v.label && !keptValueIds.has(ev.id),
        );
        if (existingValue) {
          keptValueIds.add(existingValue.id);
          if (existingValue.priceDelta !== priceDelta || existingValue.status !== 'ACTIVE') {
            await prisma.itemOptionValue.update({
              where: { id: existingValue.id },
              data: { priceDelta, status: 'ACTIVE' },
            });
          }
        } else {
          const created = await prisma.itemOptionValue.create({
            data: { groupId: group.id, label: v.label, priceDelta },
          });
          keptValueIds.add(created.id);
          group.values.push({ id: created.id, label: created.label, priceDelta, status: 'ACTIVE' });
        }
      }
    }

    const staleValueIds = groups
      .flatMap((g) => g.values)
      .filter((v) => !keptValueIds.has(v.id))
      .map((v) => v.id);

    // A value an order selected has to stay in place; archiving keeps it out of
    // the shop without breaking the order's history.
    const orderedValueIds = new Set<string>(
      staleValueIds.length
        ? (
            await prisma.orderItemOptionSelection.findMany({
              where: { optionValueId: { in: staleValueIds } },
              select: { optionValueId: true },
            })
          ).map((s) => s.optionValueId)
        : [],
    );

    const deletableValueIds = staleValueIds.filter((id) => !orderedValueIds.has(id));
    const archivableValueIds = staleValueIds.filter((id) => orderedValueIds.has(id));
    if (deletableValueIds.length) {
      await prisma.itemOptionValue.deleteMany({ where: { id: { in: deletableValueIds } } });
    }
    if (archivableValueIds.length) {
      await prisma.itemOptionValue.updateMany({
        where: { id: { in: archivableValueIds } },
        data: { status: 'ARCHIVED' },
      });
    }

    for (const group of groups) {
      if (keptGroupIds.has(group.id)) continue;
      // Deleting the group would cascade into a value an order still needs.
      if (group.values.some((v) => orderedValueIds.has(v.id))) {
        await prisma.itemOptionGroup.update({
          where: { id: group.id },
          data: { status: 'ARCHIVED' },
        });
      } else {
        await prisma.itemOptionGroup.delete({ where: { id: group.id } });
      }
    }
  }

  /**
   * Same reconciliation for variants: OrderItem.variantId is also a NoAction
   * foreign key, so a variant that has been ordered cannot be deleted.
   */
  async function reconcileItemVariants(itemId: string, variants: any[]) {
    const existing = await prisma.itemVariant.findMany({ where: { itemId } });
    const keptIds = new Set<string>();

    for (const v of variants || []) {
      if (!v?.name) continue;
      const parsed = parseFloat(v.price);
      const data = {
        size: v.size || null,
        color: v.color || null,
        material: v.material || null,
        price: Number.isFinite(parsed) ? parsed : 0,
        status: v.status || 'ACTIVE',
      };

      const match = existing.find((e) => e.name === v.name && !keptIds.has(e.id));
      if (match) {
        keptIds.add(match.id);
        await prisma.itemVariant.update({ where: { id: match.id }, data });
      } else {
        const created = await prisma.itemVariant.create({
          data: { itemId, name: v.name, ...data },
        });
        keptIds.add(created.id);
      }
    }

    const staleIds = existing.filter((e) => !keptIds.has(e.id)).map((e) => e.id);
    if (!staleIds.length) return;

    const orderedIds = new Set<string>(
      (
        await prisma.orderItem.findMany({
          where: { variantId: { in: staleIds } },
          select: { variantId: true },
        })
      ).map((o) => o.variantId as string),
    );

    const deletableIds = staleIds.filter((id) => !orderedIds.has(id));
    const archivableIds = staleIds.filter((id) => orderedIds.has(id));
    if (deletableIds.length) {
      await prisma.itemVariant.deleteMany({ where: { id: { in: deletableIds } } });
    }
    if (archivableIds.length) {
      await prisma.itemVariant.updateMany({
        where: { id: { in: archivableIds } },
        data: { status: 'ARCHIVED' },
      });
    }
  }

  /**
   * Remove an item.
   *
   * OrderItem.itemId is a NoAction foreign key, so an item that has been ordered
   * cannot be deleted. That constraint is doing the right thing: OrderItem keeps
   * no snapshot of the name or the item it was bought from, so a hard delete
   * would strip past orders of what was actually sold, and the cascades would
   * take the item's inventory and discount rules with it.
   *
   * An ordered item is therefore marked DELETED, a status every listing filters
   * out. An item nothing has ordered is deleted outright, and its variants,
   * options, inventory and discount rules cascade away with it.
   */
  async function deleteOrArchiveItem(itemId: string) {
    const orderedCount = await prisma.orderItem.count({ where: { itemId } });
    if (orderedCount > 0) {
      await prisma.item.update({
        where: { id: itemId },
        data: { status: 'DELETED' },
      });
      return;
    }
    await prisma.item.delete({ where: { id: itemId } });
  }

  /**
   * DiscountRule columns of a submitted discount. Current submissions list
   * their targets (merchantIds, categoryIds, itemIds) and clear the older
   * single itemId / categoryId; changes submitted before carry only those.
   */
  function discountRuleData(d: any) {
    const ids = (value: unknown) => (Array.isArray(value) ? JSON.stringify(value) : null);
    return {
      name: d.name,
      type: d.type,
      value: d.value,
      buyX: d.buyX ?? null,
      getY: d.getY ?? null,
      itemId: d.itemId ?? null,
      categoryId: d.categoryId ?? null,
      merchantIds: ids(d.merchantIds),
      categoryIds: ids(d.categoryIds),
      itemIds: ids(d.itemIds),
      minQuantity: d.minQuantity ?? 1,
      minAmount: d.minAmount ?? null,
      maxDiscountAmount: d.maxDiscountAmount ?? null,
      stackable: d.stackable !== false,
      // Requests from before tiers carry none: the rule keeps one value.
      tiers: serializeTiers(d.tierBasis, d.tiers),
      startDate: normalizeDiscountStartDate(d.startDate),
      endDate: normalizeDiscountEndDate(d.endDate),
      status: d.status || 'ACTIVE',
    };
  }

  // Main function to apply an approved change
  async function applyChange(
    change: any,
    context?: { actorId?: string; ipAddress?: string; userAgent?: string },
  ) {
    const { entityType, entityId, changeType, payload } = change;
    const data = JSON.parse(payload);

    switch (entityType) {
      case 'DisbursementReversal':
        if (changeType !== 'CREATE') {
          throw new Error('Invalid changeType for DisbursementReversal');
        }

        {
          const actorId = context?.actorId;
          const ipAddress = context?.ipAddress || 'N/A';
          const userAgent = context?.userAgent || 'N/A';
          const disbursementTransactionId = data?.created?.disbursementTransactionId || entityId;
          if (!disbursementTransactionId) throw new Error('Missing disbursementTransactionId');

          const tx = await prisma.disbursementTransaction.findUnique({
            where: { id: String(disbursementTransactionId) },
          });
          if (!tx) throw notFound('The disbursement to reverse was not found.');

          const statusCode = tx.statusCode;
          const isFailure = statusCode == null ? true : statusCode < 200 || statusCode >= 300;
          if (!isFailure)
            throw refused('This disbursement is not marked as failed; reversal is blocked.');

          const alreadyReversed = await auditLog.findFirst({
            where: {
              action: 'DISBURSEMENT_REVERSED',
              entity: 'DisbursementTransaction',
              entityId: tx.id,
            },
            select: { id: true },
          });
          if (alreadyReversed) {
            return;
          }

          const internalProviderId = tx.originalProviderId || tx.providerId;

          // The disbursement names its loan. A BNPL loan pays the merchant's
          // account, which no phone number maps to, and the amount net of
          // inclusive tax, so neither leads back to it. A disbursement recorded
          // without its loan is still matched as before: the borrower owning the
          // credit account, the amount, the provider and the time.
          let loanWhere: Prisma.LoanWhereInput;
          if (tx.loanId) {
            loanWhere = { id: tx.loanId };
          } else {
            const phoneMap = await prisma.phoneAccount.findFirst({
              where: { accountNumber: String(tx.creditAccount) },
              select: { phoneNumber: true },
            });
            const borrowerId = phoneMap?.phoneNumber;
            if (!borrowerId)
              throw refused(
                'Cannot find the loan: this disbursement is not linked to a loan, and no borrower is linked to its credit account.',
              );
            const windowStart = new Date(tx.createdAt.getTime() - 60 * 60 * 1000);
            const windowEnd = new Date(tx.createdAt.getTime() + 60 * 60 * 1000);
            loanWhere = {
              borrowerId,
              ...(tx.amount != null ? { loanAmount: Number(tx.amount) } : {}),
              createdAt: { gte: windowStart, lte: windowEnd },
              product: { providerId: internalProviderId },
            };
          }

          const loan = await prisma.loan.findFirst({
            where: loanWhere,
            include: {
              payments: { select: { id: true } },
              pendingPayments: { select: { id: true, status: true } },
              product: {
                include: { provider: { include: { ledgerAccounts: true } } },
              },
              journalEntries: { include: { entries: true } },
            },
            orderBy: { createdAt: 'desc' },
          });

          if (!loan)
            throw refused('No matching loan found to reverse for this failed disbursement.');

          // Only block reversal if there are actual completed payments
          // PENDING or FAILED payment attempts should not block reversal
          const completedPendingPayments = (loan.pendingPayments || []).filter(
            (pp: { status: string }) => pp.status === 'COMPLETED',
          );
          if ((loan.payments?.length ?? 0) > 0 || completedPendingPayments.length > 0) {
            throw refused('Loan already has payment activity; reversal is blocked.');
          }

          const disbJournalEntries = (loan.journalEntries || []).filter((j) =>
            isDisbursementJournal(j.description),
          );
          if (!disbJournalEntries.length)
            throw refused('No loan disbursement journal entry found; reversal is blocked.');

          const accrualJournalEntries = (loan.journalEntries || []).filter((j) => {
            const d = String(j.description || '').toLowerCase();
            return d.includes('daily interest accrual') || d.includes('daily penalty accrual');
          });

          const provider = loan.product.provider;

          const reversalResult = await prisma.$transaction(async (db) => {
            const reversalJe = await db.journalEntry.create({
              data: {
                providerId: provider.id,
                loanId: loan.id,
                date: new Date(),
                description: `Reversal: failed external disbursement for loan ${loan.id} (tx ${tx.id})`,
              },
            });

            for (const je of disbJournalEntries) {
              for (const e of je.entries) {
                const reverseType = e.type === 'Debit' ? 'Credit' : 'Debit';
                await db.ledgerEntry.create({
                  data: {
                    journalEntryId: reversalJe.id,
                    ledgerAccountId: e.ledgerAccountId,
                    type: reverseType,
                    amount: e.amount,
                  },
                });

                const delta = e.type === 'Debit' ? -e.amount : e.amount;
                await db.ledgerAccount.update({
                  where: { id: e.ledgerAccountId },
                  data: { balance: { increment: delta } },
                });
              }
            }

            // Also unwind any receivable accrual postings that may have been
            // created before the disbursement failure was identified.
            // Without this, Interest/Penalty/Tax receivables can remain on
            // the books even after the loan is marked REVERSED.
            for (const je of accrualJournalEntries) {
              for (const e of je.entries) {
                const reverseType = e.type === 'Debit' ? 'Credit' : 'Debit';
                await db.ledgerEntry.create({
                  data: {
                    journalEntryId: reversalJe.id,
                    ledgerAccountId: e.ledgerAccountId,
                    type: reverseType,
                    amount: e.amount,
                  },
                });

                const delta = e.type === 'Debit' ? -e.amount : e.amount;
                await db.ledgerAccount.update({
                  where: { id: e.ledgerAccountId },
                  data: { balance: { increment: delta } },
                });
              }
            }

            // Give back what the disbursement took: BNPL takes the amount net of
            // inclusive tax (netDisbursedAmount, set by BNPL only), other loans the full amount.
            await db.loanProvider.update({
              where: { id: provider.id },
              data: { initialBalance: { increment: loan.netDisbursedAmount ?? loan.loanAmount } },
            });

            await db.loan.update({
              where: { id: loan.id },
              data: {
                repaymentStatus: 'REVERSED',
                repaymentBehavior: 'REVERSED',
                // Reset accrual tracking so the reversed loan doesn't
                // carry orphaned receivable balances.
                interestAccruedAmount: 0,
                interestAccruedThroughDate: null,
                penaltyAccruedAmount: 0,
                penaltyAccruedThroughDate: null,
                penaltyAmount: 0,
              },
            });

            await db.loanApplication
              .update({
                where: { id: loan.loanApplicationId },
                data: { status: 'REVERSED' },
              })
              .catch(() => null);

            // Delete all DisbursementTransaction records associated with this loan
            await db.disbursementTransaction.deleteMany({
              where: { loanId: loan.id } as any, // Type assertion until Prisma client is regenerated
            });

            return { loanId: loan.id, reversalJournalEntryId: reversalJe.id };
          });

          await createAuditLog({
            actorId: actorId || 'N/A',
            action: 'DISBURSEMENT_REVERSED',
            entity: 'DisbursementTransaction',
            entityId: tx.id,
            details: {
              disbursementTransactionId: tx.id,
              loanId: reversalResult.loanId,
              reversalJournalEntryId: reversalResult.reversalJournalEntryId,
              creditAccount: tx.creditAccount,
              providerId: internalProviderId,
              statusCode: tx.statusCode,
            },
            ipAddress,
            userAgent,
          });
        }
        break;

      case 'DisbursementCancel':
        if (changeType !== 'CREATE') {
          throw new Error('Invalid changeType for DisbursementCancel');
        }

        {
          const actorId = context?.actorId;
          const ipAddress = context?.ipAddress || 'N/A';
          const userAgent = context?.userAgent || 'N/A';
          const disbursementTransactionId = data?.created?.disbursementTransactionId || entityId;
          const cbsTransactionId = data?.created?.cbsTransactionId;

          if (!disbursementTransactionId) throw new Error('Missing disbursementTransactionId');
          if (!cbsTransactionId) throw new Error('Missing cbsTransactionId');

          const tx = await prisma.disbursementTransaction.findUnique({
            where: { id: String(disbursementTransactionId) },
          });
          if (!tx) throw new Error('DisbursementTransaction not found');

          // Check if already cancelled
          const alreadyCancelled = await auditLog.findFirst({
            where: {
              action: 'DISBURSEMENT_CANCELLED',
              entity: 'DisbursementTransaction',
              entityId: tx.id,
            },
            select: { id: true },
          });
          if (alreadyCancelled) {
            return;
          }

          // Check if already reversed
          const alreadyReversed = await auditLog.findFirst({
            where: {
              action: 'DISBURSEMENT_REVERSED',
              entity: 'DisbursementTransaction',
              entityId: tx.id,
            },
            select: { id: true },
          });
          if (alreadyReversed) {
            throw new Error('This disbursement has already been reversed and cannot be cancelled.');
          }

          const previousTransactionId = tx.transactionId;
          const previousStatusCode = tx.statusCode;

          // Update the disbursement transaction with the CBS transaction ID and mark as success
          await prisma.disbursementTransaction.update({
            where: { id: disbursementTransactionId },
            data: {
              transactionId: cbsTransactionId,
              statusCode: 200,
            },
          });

          await createAuditLog({
            actorId: actorId || 'N/A',
            action: 'DISBURSEMENT_CANCELLED',
            entity: 'DisbursementTransaction',
            entityId: tx.id,
            details: {
              disbursementTransactionId: tx.id,
              cbsTransactionId,
              previousTransactionId,
              previousStatusCode,
              newStatusCode: 200,
              providerId: tx.providerId,
              creditAccount: tx.creditAccount,
              amount: tx.amount,
              loanId: (tx as any).loanId ?? data?.created?.loanId ?? null,
            },
            ipAddress,
            userAgent,
          });
        }
        break;

      case 'LoanReversal':
        // Handle reversal for "posted" loans that don't have a DisbursementTransaction
        if (changeType !== 'CREATE') {
          throw new Error('Invalid changeType for LoanReversal');
        }

        {
          const actorId = context?.actorId;
          const ipAddress = context?.ipAddress || 'N/A';
          const userAgent = context?.userAgent || 'N/A';
          const loanId = data?.created?.loanId || entityId;

          if (!loanId) throw new Error('Missing loanId for LoanReversal');

          // Check if already reversed
          const alreadyReversedLoan = await auditLog.findFirst({
            where: {
              action: 'LOAN_REVERSED',
              entity: 'Loan',
              entityId: loanId,
            },
            select: { id: true },
          });
          if (alreadyReversedLoan) {
            return; // Already processed, silently succeed
          }

          const loan = await prisma.loan.findUnique({
            where: { id: loanId },
            include: {
              payments: { select: { id: true } },
              pendingPayments: { select: { id: true, status: true } },
              product: {
                include: { provider: { include: { ledgerAccounts: true } } },
              },
              journalEntries: { include: { entries: true } },
            },
          });

          if (!loan) throw notFound('The loan to reverse was not found.');

          // Only block reversal if there are actual completed payments
          // PENDING or FAILED payment attempts should not block reversal
          const completedPendingPayments = (loan.pendingPayments || []).filter(
            (pp: { status: string }) => pp.status === 'COMPLETED',
          );
          if ((loan.payments?.length ?? 0) > 0 || completedPendingPayments.length > 0) {
            throw refused('Loan already has payment activity; reversal is blocked.');
          }

          const disbJournalEntries = (loan.journalEntries || []).filter((j) =>
            isDisbursementJournal(j.description),
          );

          const accrualJournalEntries = (loan.journalEntries || []).filter((j) => {
            const d = String(j.description || '').toLowerCase();
            return d.includes('daily interest accrual') || d.includes('daily penalty accrual');
          });

          const provider = loan.product?.provider;
          if (!provider) throw new Error('Provider not found for loan reversal');

          await prisma.$transaction(async (db) => {
            // Only create reversal journal entries if there are entries to reverse
            if (disbJournalEntries.length > 0 || accrualJournalEntries.length > 0) {
              const reversalJe = await db.journalEntry.create({
                data: {
                  providerId: provider.id,
                  loanId: loan.id,
                  date: new Date(),
                  description: `Reversal: posted loan ${loan.id}`,
                },
              });

              for (const je of disbJournalEntries) {
                for (const e of je.entries) {
                  const reverseType = e.type === 'Debit' ? 'Credit' : 'Debit';
                  await db.ledgerEntry.create({
                    data: {
                      journalEntryId: reversalJe.id,
                      ledgerAccountId: e.ledgerAccountId,
                      type: reverseType,
                      amount: e.amount,
                    },
                  });

                  const delta = e.type === 'Debit' ? -e.amount : e.amount;
                  await db.ledgerAccount.update({
                    where: { id: e.ledgerAccountId },
                    data: { balance: { increment: delta } },
                  });
                }
              }

              for (const je of accrualJournalEntries) {
                for (const e of je.entries) {
                  const reverseType = e.type === 'Debit' ? 'Credit' : 'Debit';
                  await db.ledgerEntry.create({
                    data: {
                      journalEntryId: reversalJe.id,
                      ledgerAccountId: e.ledgerAccountId,
                      type: reverseType,
                      amount: e.amount,
                    },
                  });

                  const delta = e.type === 'Debit' ? -e.amount : e.amount;
                  await db.ledgerAccount.update({
                    where: { id: e.ledgerAccountId },
                    data: { balance: { increment: delta } },
                  });
                }
              }
            }

            // Restore provider balance: what the disbursement took (BNPL: net of inclusive tax)
            await db.loanProvider.update({
              where: { id: provider.id },
              data: { initialBalance: { increment: loan.netDisbursedAmount ?? loan.loanAmount } },
            });

            // Mark loan as reversed
            await db.loan.update({
              where: { id: loan.id },
              data: {
                repaymentStatus: 'REVERSED',
                repaymentBehavior: 'REVERSED',
                interestAccruedAmount: 0,
                interestAccruedThroughDate: null,
                penaltyAccruedAmount: 0,
                penaltyAccruedThroughDate: null,
                penaltyAmount: 0,
              },
            });

            // Update loan application status if it exists
            if (loan.loanApplicationId) {
              await db.loanApplication
                .update({
                  where: { id: loan.loanApplicationId },
                  data: { status: 'REVERSED' },
                })
                .catch(() => null);
            }

            // Delete any disbursement transaction records for this loan (if any exist)
            await db.disbursementTransaction.deleteMany({
              where: { loanId: loan.id } as any,
            });
          });

          await createAuditLog({
            actorId: actorId || 'N/A',
            action: 'LOAN_REVERSED',
            entity: 'Loan',
            entityId: loan.id,
            details: {
              loanId: loan.id,
              borrowerId: loan.borrowerId,
              providerId: provider.id,
              amount: loan.loanAmount,
              isPosted: true,
            },
            ipAddress,
            userAgent,
          });
        }
        break;

      case 'LoanCancel':
        // Handle cancel for "posted" loans - marks the loan as having a valid CBS transaction
        if (changeType !== 'CREATE') {
          throw new Error('Invalid changeType for LoanCancel');
        }

        {
          const actorId = context?.actorId;
          const ipAddress = context?.ipAddress || 'N/A';
          const userAgent = context?.userAgent || 'N/A';
          const loanId = data?.created?.loanId || entityId;
          const cbsTransactionId = data?.created?.cbsTransactionId;

          if (!loanId) throw new Error('Missing loanId for LoanCancel');
          if (!cbsTransactionId) throw new Error('Missing cbsTransactionId for LoanCancel');

          // Check if already cancelled or reversed
          const alreadyProcessedLoan = await auditLog.findFirst({
            where: {
              action: { in: ['LOAN_CANCELLED', 'LOAN_REVERSED'] },
              entity: 'Loan',
              entityId: loanId,
            },
            select: { id: true, action: true },
          });
          if (alreadyProcessedLoan) {
            return; // Already processed, silently succeed
          }

          const loan = await prisma.loan.findUnique({
            where: { id: loanId },
            include: {
              product: { include: { provider: true } },
            },
          });

          if (!loan) throw new Error('Loan not found for cancel');

          const provider = loan.product?.provider;
          if (!provider) throw new Error('Provider not found for loan cancel');

          // Create a disbursement transaction record with success status
          await prisma.disbursementTransaction.create({
            data: {
              loanId: loan.id,
              transactionId: cbsTransactionId,
              providerId: provider.id,
              originalProviderId: provider.id,
              creditAccount: loan.borrowerId,
              amount: loan.loanAmount,
              disbursementStatus: 'SUCCESS',
              statusCode: 200,
              requestPayload: JSON.stringify({ loanId, cbsTransactionId }),
              responsePayload: JSON.stringify({ status: 'cancelled' }),
            } as any,
          });

          await createAuditLog({
            actorId: actorId || 'N/A',
            action: 'LOAN_CANCELLED',
            entity: 'Loan',
            entityId: loan.id,
            details: {
              loanId: loan.id,
              cbsTransactionId,
              borrowerId: loan.borrowerId,
              providerId: provider.id,
              amount: loan.loanAmount,
              isPosted: true,
            },
            ipAddress,
            userAgent,
          });
        }
        break;

      case 'EligibilityList':
        if (changeType === 'CREATE') {
          await applyEligibilityList(change, data);
        }
        break;
      case 'DataProvisioningConfig':
        if (changeType === 'UPDATE') {
          await prisma.dataProvisioningConfig.update({
            where: { id: entityId },
            data: {
              name: data.updated.name,
              columns: JSON.stringify(data.updated.columns),
            },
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
              data: {
                dataProvisioningConfigId: null,
                eligibilityUploadId: null,
                eligibilityFilter: null,
              },
            });

            await tx.provisionedData.deleteMany({
              where: { configId: entityId },
            });
            await tx.dataProvisioningUpload.deleteMany({
              where: { configId: entityId },
            });
            await tx.dataProvisioningConfig.delete({ where: { id: entityId } });
          });
        }
        break;
      case 'DataProvisioningUpload':
        if (changeType === 'CREATE') {
          await applyDataProvisioningUpload(change, data);
        }
        break;
      case 'LoanProvider':
        if (changeType === 'UPDATE') {
          const {
            id,
            products,
            dataProvisioningConfigs,
            termsAndConditions,
            ledgerAccounts,
            ...providerData
          } = data.updated;

          // Remove nested relation arrays or other non-scalar fields before updating
          const updateData: any = { ...providerData, status: 'Active' };
          for (const k of Object.keys(updateData)) {
            if (Array.isArray(updateData[k])) {
              delete updateData[k];
            }
          }

          await prisma.loanProvider.update({
            where: { id: entityId },
            data: updateData,
          });
        } else if (changeType === 'CREATE') {
          await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            const providerToCreate = {
              ...data.created,
              initialBalance: data.created.startingCapital,
              status: 'Active',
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
                id: 'col-ext-0',
                name: 'AccountNumber',
                type: 'string',
                isIdentifier: true,
                options: [],
              },
              {
                id: 'col-ext-1',
                name: 'AccountOpeningDate',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-2',
                name: 'CustomerName',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-3',
                name: 'Country',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-4',
                name: 'Street',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-5',
                name: 'City',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-6',
                name: 'Nationality',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-7',
                name: 'Residence',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-8',
                name: 'NationalId',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-9',
                name: 'ResidenceRegion',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-10',
                name: 'Gender',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-11',
                name: 'DateOfBirth',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-12',
                name: 'MaritalStatus',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-13',
                name: 'Occupation',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-14',
                name: 'EmployersName',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-15',
                name: 'NetMonthlyIncome',
                type: 'number',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-16',
                name: 'Woreda',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-17',
                name: 'MotherName',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
              {
                id: 'col-ext-18',
                name: 'SubCity',
                type: 'string',
                isIdentifier: false,
                options: [],
              },
            ];

            try {
              await tx.dataProvisioningConfig.create({
                data: {
                  providerId: newProvider.id,
                  name: 'ExternalCustomerInfo',
                  columns: JSON.stringify(desiredColumns),
                },
              });
            } catch (e) {
              // ignore create conflicts
            }

            return newProvider;
          });
        } else if (changeType === 'DELETE') {
          const productCount = await prisma.loanProduct.count({
            where: { providerId: entityId },
          });
          if (productCount > 0) {
            throw new Error(
              'Cannot delete provider with associated products. Remove or reassign products before approving deletion.',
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
        break;
      case 'LoanProduct':
        if (changeType === 'UPDATE') {
          const activeLoanCount = await prisma.loan.count({
            where: {
              productId: entityId,
              repaymentStatus: 'Unpaid',
            },
          });

          // Fields that are safe to update even with active loans.
          // These don't change the terms of existing loan contracts.
          const safeFieldsWithActiveLoans = new Set([
            'salaryAdvanceMappings', // Just controls who can apply for NEW loans
            'status', // Enable/disable product for new applications
            'eligibilityFilter', // Controls eligibility for NEW loans
            'eligibilityUploadId', // Related to eligibility for NEW loans
            'dataProvisioningEnabled', // Data provisioning settings
            'dataProvisioningConfigId',
          ]);

          const { loanAmountTiers, eligibilityUpload, ...restOfUpdateData } = data.updated;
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

          const hasUnsafeChanges = actuallyChangedFields.some(
            (field) => !safeFieldsWithActiveLoans.has(field),
          );

          if (activeLoanCount > 0 && hasUnsafeChanges) {
            const unsafeFields = actuallyChangedFields.filter(
              (f) => !safeFieldsWithActiveLoans.has(f),
            );
            throw new Error(
              `Cannot approve edits to this loan product because it has active loans (${activeLoanCount}). ` +
                `The following fields cannot be changed: ${unsafeFields.join(', ')}. ` +
                'Create a new product/version for new terms to preserve contract integrity. ' +
                'Note: You can still update salary mappings, eligibility filters, and product status.',
            );
          }

          // Keep product disabled even after an approved update per requested policy
          const updateData = { ...restOfUpdateData, status: 'Disabled' };

          if (updateData.serviceFee && typeof updateData.serviceFee === 'object') {
            updateData.serviceFee = JSON.stringify(updateData.serviceFee);
          }
          if (updateData.dailyFee && typeof updateData.dailyFee === 'object') {
            updateData.dailyFee = JSON.stringify(updateData.dailyFee);
          }
          if (updateData.penaltyRules && Array.isArray(updateData.penaltyRules)) {
            updateData.penaltyRules = JSON.stringify(updateData.penaltyRules);
          }

          // Convert any relation-id scalars (fields ending with 'Id') into
          // nested relation updates that Prisma expects (connect/disconnect).
          for (const key of Object.keys(updateData)) {
            if (key === 'id') continue;
            if (key.endsWith('Id')) {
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
            'name',
            'description',
            'icon',
            'minLoan',
            'maxLoan',
            'isSalaryAdvance',
            'advancePercent',
            'salaryAdvanceMappings',
            'duration',
            'installments',
            'repaymentIntervalDays',
            'status',
            'allowConcurrentLoans',
            'serviceFee',
            'serviceFeeEnabled',
            'dailyFee',
            'dailyFeeEnabled',
            'penaltyRules',
            'penaltyRulesEnabled',
            'dataProvisioningEnabled',
            'eligibilityFilter',
            'penaltyPerInstallment',
          ]);

          const allowedRelations = new Set([
            'provider',
            'dataProvisioningConfig',
            'loanCycleConfig',
            'eligibilityUpload',
            'loans',
            'loanAmountTiers',
            'scoringConfiguration',
            'loanApplications',
            'requiredDocuments',
          ]);

          const sanitizedData: any = {};
          for (const [k, v] of Object.entries(updateData)) {
            if (allowedScalars.has(k) || allowedRelations.has(k)) {
              sanitizedData[k] = v;
            } else {
              // Skip unknown fields (they may belong to a newer schema).
              // Keep a lightweight server-side log for debugging.
              console.warn(`[approvals] skipping unknown field on LoanProduct.update: ${k}`);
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
            if (loanAmountTiers && Array.isArray(loanAmountTiers) && loanAmountTiers.length > 0) {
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
        } else if (changeType === 'CREATE') {
          const productToCreate = {
            ...data.created,
            status: 'Disabled',
            serviceFee: JSON.stringify(data.created.serviceFee || { type: 'percentage', value: 0 }),
            dailyFee: JSON.stringify(
              data.created.dailyFee || {
                type: 'percentage',
                value: 0,
                calculationBase: 'principal',
              },
            ),
            penaltyRules: JSON.stringify(data.created.penaltyRules || []),
          };
          await prisma.loanProduct.create({
            data: productToCreate,
          });
        } else if (changeType === 'DELETE') {
          await prisma.loanProduct.delete({ where: { id: entityId } });
        }
        break;
      case 'LoanCycleConfig':
        if (changeType === 'UPDATE') {
          const prodId = entityId;
          const updated = data.updated || {};
          await prisma.loanCycleConfig.updateMany({
            where: { productId: prodId },
            data: {
              metric: updated.metric,
              enabled: typeof updated.enabled === 'boolean' ? updated.enabled : true,
              cycleRanges: updated.cycleRanges ? JSON.stringify(updated.cycleRanges) : undefined,
              grades: updated.grades ? JSON.stringify(updated.grades) : undefined,
            },
          });
        } else if (changeType === 'CREATE') {
          const prodId = entityId;
          const created = data.created || {};
          await prisma.loanCycleConfig.create({
            data: {
              productId: prodId as string,
              metric: created.metric,
              enabled: typeof created.enabled === 'boolean' ? created.enabled : true,
              cycleRanges: created.cycleRanges
                ? JSON.stringify(created.cycleRanges)
                : JSON.stringify([]),
              grades: created.grades ? JSON.stringify(created.grades) : JSON.stringify([]),
            },
          });
        } else if (changeType === 'DELETE') {
          await prisma.loanCycleConfig.deleteMany({
            where: { productId: entityId },
          });
        }
        break;
      case 'ScoringRules':
        await prisma.$transaction(async (tx) => {
          const historyRecord = await tx.scoringConfigurationHistory.create({
            data: {
              providerId: entityId,
              parameters: JSON.stringify(data.updated),
            },
          });

          if (data.appliedProductIds && data.appliedProductIds.length > 0) {
            await tx.scoringConfigurationProduct.createMany({
              data: data.appliedProductIds.map((productId: string) => ({
                configId: historyRecord.id,
                productId: productId,
                assignedBy: change.createdById,
              })),
            });
          }

          await tx.scoringParameter.deleteMany({
            where: { providerId: entityId },
          });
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
        break;
      case 'TermsAndConditions':
        await prisma.$transaction(async (tx) => {
          const { providerId, content } = data.updated;
          await tx.termsAndConditions.updateMany({
            where: { providerId },
            data: { isActive: false },
          });

          const latestVersion = await tx.termsAndConditions.findFirst({
            where: { providerId },
            orderBy: { version: 'desc' },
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
        break;
      case 'Tax':
        if (changeType === 'UPDATE') {
          await prisma.tax.update({
            where: { id: entityId },
            data: { ...data.updated, status: 'ACTIVE' },
          });
        } else if (changeType === 'CREATE') {
          const { id, ...creationData } = data.created;
          await prisma.tax.create({
            data: { ...creationData, status: 'ACTIVE' },
          });
        } else if (changeType === 'DELETE') {
          await prisma.tax.delete({ where: { id: entityId } });
        }
        break;

      case 'DeliveryAgreementTemplate':
        if (changeType === 'CREATE') {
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
        break;

      case 'Merchant':
        if (changeType === 'CREATE') {
          const { id: _mid, createdAt: _mca, updatedAt: _mua, ...merchantData } = data.created;
          // Never overwrite another merchant: a name or account number already on
          // file refuses the approval (the change stays pending for a rejection).
          const duplicate = await merchantDuplicateError(prisma, merchantData);
          if (duplicate) throw conflict(duplicate);
          try {
            await prisma.merchant.create({
              data: { ...merchantData, status: merchantData.status ?? 'ACTIVE' },
            });
          } catch (error) {
            if ((error as { code?: string })?.code === 'P2002')
              throw conflict('A merchant with this name or account number already exists.');
            throw error;
          }
        } else if (changeType === 'UPDATE') {
          const duplicate = await merchantDuplicateError(prisma, data.updated ?? {}, {
            merchantId: entityId,
          });
          if (duplicate) throw conflict(duplicate);
          await prisma.merchant.update({
            where: { id: entityId },
            data: { ...data.updated },
          });
        } else if (changeType === 'DELETE') {
          await prisma.merchant.update({
            where: { id: entityId },
            data: { status: 'INACTIVE' },
          });
        }
        break;

      case 'MerchantItem':
        if (changeType === 'CREATE') {
          const { variants, optionGroups, ...itemData } = data.created;
          await prisma.item.create({
            data: {
              ...itemData,
              variants: variants?.length
                ? {
                    create: variants.map((v: any) => ({
                      name: v.name,
                      size: v.size || null,
                      color: v.color || null,
                      material: v.material || null,
                      price: parseFloat(v.price),
                      status: v.status || 'ACTIVE',
                    })),
                  }
                : undefined,
              optionGroups: optionGroups?.length
                ? {
                    create: optionGroups.map((g: any) => ({
                      name: g.name,
                      values: g.values?.length
                        ? {
                            create: g.values.map((v: any) => ({
                              label: v.label,
                              priceDelta: parseFloat(v.priceDelta || '0'),
                            })),
                          }
                        : undefined,
                    })),
                  }
                : undefined,
            },
          });
        } else if (changeType === 'UPDATE') {
          const { variants, optionGroups, ...updateFields } = data.updated;
          // A delete approved after this change was raised leaves the item as
          // DELETED. Applying the update would silently bring it back.
          const currentItem = await prisma.item.findUnique({
            where: { id: entityId },
            select: { status: true },
          });
          if (!currentItem || currentItem.status === 'DELETED') {
            throw new Error('This item has been deleted and can no longer be updated');
          }
          // Only send fields that are actually present. Required columns must
          // never be set to null: an older payload can carry price: null (an
          // empty price used to be parsed to NaN and serialised as null), which
          // makes prisma.item.update fail with a confusing
          // "Unknown argument `merchantId`" validation error.
          const itemData: any = {};
          for (const key of ['merchantId', 'categoryId', 'name', 'status', 'sellingOption']) {
            if (updateFields[key] !== undefined && updateFields[key] !== null) {
              itemData[key] = updateFields[key];
            }
          }
          for (const key of ['description', 'nameAm', 'descriptionAm', 'imageUrl', 'videoUrl']) {
            if (key in updateFields) itemData[key] = updateFields[key] ?? null;
          }
          const nextPrice = Number(updateFields.price);
          if (
            updateFields.price !== null &&
            updateFields.price !== undefined &&
            Number.isFinite(nextPrice)
          ) {
            itemData.price = nextPrice;
          }
          if (
            updateFields.requiresMerchantAvailabilityConfirmation !== undefined &&
            updateFields.requiresMerchantAvailabilityConfirmation !== null
          ) {
            itemData.requiresMerchantAvailabilityConfirmation =
              !!updateFields.requiresMerchantAvailabilityConfirmation;
          }
          if (updateFields.trackInventory !== undefined && updateFields.trackInventory !== null) {
            itemData.trackInventory = !!updateFields.trackInventory;
          }
          await prisma.item.update({
            where: { id: entityId },
            data: itemData,
          });
          // Reconcile rather than delete-and-recreate: past orders hold NoAction
          // foreign keys into option values and variants.
          if (optionGroups) {
            await reconcileItemOptionGroups(entityId as string, optionGroups);
          }
          if (variants) {
            await reconcileItemVariants(entityId as string, variants);
          }
        } else if (changeType === 'DELETE') {
          await deleteOrArchiveItem(entityId as string);
        }
        break;

      case 'MerchantDiscountRule':
        // Bank and merchant discounts (marketplace discount-rules.route.ts). The
        // owner (merchantId) is set on creation only.
        if (changeType === 'CREATE') {
          const d = data.created;
          await prisma.discountRule.create({
            data: { ...discountRuleData(d), merchantId: d.merchantId ?? null },
          });
        } else if (changeType === 'UPDATE') {
          await prisma.discountRule.update({
            where: { id: entityId },
            data: discountRuleData(data.updated),
          });
        } else if (changeType === 'DELETE') {
          await prisma.discountRule.delete({ where: { id: entityId } });
        }
        break;

      case 'MerchantLocation':
        if (changeType === 'CREATE') {
          const loc = data.created;
          await prisma.stockLocation.create({
            data: {
              name: loc.name,
              address: loc.address,
              contactInfo: loc.contactInfo,
              branchId: loc.branchId,
              merchantId: loc.merchantId,
              status: loc.status || 'ACTIVE',
            },
          });
        } else if (changeType === 'UPDATE') {
          const loc = data.updated;
          await prisma.stockLocation.update({
            where: { id: entityId },
            data: {
              name: loc.name,
              address: loc.address,
              contactInfo: loc.contactInfo,
              branchId: loc.branchId,
              status: loc.status,
            },
          });
        } else if (changeType === 'DELETE') {
          await prisma.stockLocation.delete({ where: { id: entityId } });
        }
        break;

      case 'PendingPaymentResolve':
        if (changeType !== 'CREATE') {
          throw refused('Invalid changeType for PendingPaymentResolve');
        }

        {
          // Every refusal below is an AppError, so the checker reads why
          // (a plain Error reaches them as "An unexpected error occurred").
          const actorId = context?.actorId;
          const ipAddress = context?.ipAddress || 'N/A';
          const userAgent = context?.userAgent || 'N/A';
          const pendingPaymentId = data?.created?.pendingPaymentId || entityId;
          const ftReference = data?.created?.ftReference;
          const loanId = data?.created?.loanId;
          const paymentAmount = Number(data?.created?.amount);

          if (!pendingPaymentId) throw refused('Missing pendingPaymentId');
          if (!ftReference) throw refused('Missing FT reference number');
          if (!loanId) throw refused('Missing loanId');
          if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
            throw refused('Missing or invalid payment amount');
          }

          const pendingPayment = await prisma.pendingPayment.findUnique({
            where: { id: pendingPaymentId },
          });
          if (!pendingPayment) throw notFound('Pending payment not found');
          if (!isResolvablePendingPaymentStatus(pendingPayment.status)) {
            // The gateway callback settled it while the request sat in the
            // queue; the money is already on the loan, so approving is a no-op.
            return;
          }

          // The FT reference becomes the payment's identity, so a duplicate one
          // would mean the same bank transaction being booked twice.
          const duplicateReference = await prisma.pendingPayment.findUnique({
            where: { transactionId: String(ftReference) },
            select: { id: true },
          });
          if (duplicateReference && duplicateReference.id !== pendingPaymentId) {
            throw conflict(
              `FT reference ${ftReference} is already recorded against another payment, so it cannot settle this one. Nothing was recorded: reject this request.`,
            );
          }

          // The maker states when the money actually moved; penalty accrual and
          // installment status must be computed as of that date, not today.
          const paymentDate = data?.created?.paymentDate
            ? startOfDay(new Date(data.created.paymentDate))
            : getAsOfDate();

          const [loan, taxConfigs] = await Promise.all([
            prisma.loan.findUnique({
              where: { id: loanId },
              include: {
                product: {
                  include: { provider: { include: { ledgerAccounts: true } } },
                },
                payments: { orderBy: { date: 'asc' } },
              },
            }),
            prisma.tax.findMany({ where: { status: 'ACTIVE' } }),
          ]);
          if (!loan) throw notFound(`Loan with ID ${loanId} not found.`);
          // Paid off another way (the gateway, another resolution) while this
          // intent stayed open: its money is most likely on the loan already.
          if (loan.repaymentStatus === 'Paid') throw conflict(alreadyPaidMessage(paymentAmount));

          await prisma.$transaction(async (tx) => {
            // Claim the intent first: a gateway callback arriving mid-approval
            // blocks on this row and then finds nothing left to settle.
            const claim = await tx.pendingPayment.updateMany({
              where: {
                id: pendingPaymentId,
                status: { in: RESOLVABLE_PENDING_PAYMENT_STATUSES },
              },
              data: { status: 'COMPLETED', transactionId: String(ftReference) },
            });
            if (claim.count === 0) {
              throw conflict('This payment has already been processed.');
            }

            const result = await applyBnplRepayment(tx, {
              loan: loan as any,
              taxConfigs: taxConfigs as any,
              paymentAmount,
              paymentDate,
              describeJournal: (installmentNumber) =>
                installmentNumber === null
                  ? `Manual resolution for pending payment ${pendingPaymentId} (FT: ${ftReference})`
                  : `Manual resolution for installment ${installmentNumber} of loan ${loan.id}, pending payment ${pendingPaymentId} (FT: ${ftReference})`,
              auditActorId: loan.borrowerId,
              auditDetails: {
                transactionId: ftReference,
                resolvedBy: actorId || 'N/A',
              },
              logLabel: '[PENDING_PAYMENT_RESOLVE]',
              logId: pendingPaymentId,
            });

            // Unlike the gateway callback — which must accept the HTTP request
            // either way — a checker is standing in front of this, so refuse the
            // approval instead of silently booking nothing.
            if (result.outcome === 'OVERPAYMENT') {
              throw refused(overpaymentMessage(paymentAmount, result.scope, result.due), {
                scope: result.scope,
                due: result.due,
              });
            }
          });

          await createAuditLog({
            actorId: actorId || 'N/A',
            action: 'PENDING_PAYMENT_RESOLVED',
            entity: 'PendingPayment',
            entityId: pendingPaymentId,
            details: {
              pendingPaymentId,
              ftReference,
              loanId: loan.id,
              borrowerId: loan.borrowerId,
              amount: paymentAmount,
              paymentDate: paymentDate.toISOString(),
            },
            ipAddress,
            userAgent,
          });

          // Stop CBS NPL monitoring once this borrower has nothing unpaid left.
          // Best-effort and self-gating: it no-ops while unpaid loans remain.
          void syncCbsDeletionForBorrower(loan.borrowerId, {
            source: 'MANUAL',
            actorId: actorId || undefined,
          });
        }
        break;

      case 'DirectPaymentResolve':
        if (changeType !== 'CREATE') {
          throw refused('Invalid changeType for DirectPaymentResolve');
        }

        {
          const actorId = context?.actorId || 'N/A';
          const paymentId = data?.created?.directPendingPaymentId || entityId;
          const ftReference = data?.created?.ftReference ? String(data.created.ftReference) : null;
          if (!paymentId) throw refused('Missing directPendingPaymentId');
          if (!ftReference) throw refused('Missing FT reference number');

          let transition;
          try {
            // Same effects as the bank confirming it: COMPLETED, FT recorded,
            // order DELIVERED. Null when the bank confirmed it while the request
            // waited, in which case approving changes nothing.
            transition = await resolvePushPaymentManually(paymentId, ftReference, actorId);
          } catch (error) {
            if (error instanceof FtConflictError) throw conflict(error.message);
            throw error;
          }

          await createAuditLog({
            actorId,
            action: 'DIRECT_PAYMENT_RESOLVED',
            entity: 'ORDER',
            entityId: data?.created?.orderId,
            details: {
              directPendingPaymentId: paymentId,
              transactionId: data?.created?.transactionId,
              ftReference,
              amount: data?.created?.amount,
              alreadyConfirmed: !transition,
            },
            ipAddress: context?.ipAddress || 'N/A',
            userAgent: context?.userAgent || 'N/A',
          });

          if (transition) {
            const settled = transition;
            after(() => notifyPaymentUpdate(settled));
          }
        }
        break;

      default:
        throw new Error(`Unknown entity type for approval: ${entityType}`);
    }
  }

  return { applyChange };
}

export type ApprovalsApplyScript = ReturnType<typeof approvalsApplyScript>;
