import { Inject, Injectable, Logger } from '@nestjs/common';
import { checkUpload, decodeBase64 } from '#core/domain/uploads.js';
import { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import type {
  ChangeRequestSubmitter,
  ChangeSubmission,
  SubmittedChange,
} from '#modules/gebeya-core/application/change-request.port.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';
import {
  badRequest,
  conflict,
  forbidden,
  gebeyaError,
  notFound,
} from '#modules/gebeya-core/application/gebeya-error.js';
import {
  checkerModuleFor,
  collectProviderIds,
  describeGeneralChange,
  describePaymentChange,
  describeReversalChange,
  GENERAL_EXCLUDED_ENTITY_TYPES,
  generalProviderId,
  MERCHANT_ENTITY_TYPES,
  merchantEntityName,
  PAYMENT_ENTITY_TYPES,
  replaceProviderIds,
  REVERSAL_ENTITY_TYPES,
  reversalProviderId,
  sanitizeForList,
  sanitizeForStorage,
  sanitizeKeepFiles,
  storedFileId,
  uploadFileOf,
  withFileContent,
  withStoredFile,
} from '../domain/change-payload.js';
import {
  CHANGE_HANDLERS,
  CHANGE_REQUEST_FILES,
  CHANGE_REQUEST_STORE,
  type ChangeActorContext,
  type ChangeRequestFiles,
  type ChangeHandler,
  type ChangeHandlerRegistry,
  type ChangeRequestStore,
} from './change-request.ports.js';

/** In-memory handler registry, filled by the business modules at start-up. */
export class InMemoryChangeHandlerRegistry implements ChangeHandlerRegistry {
  private readonly handlers = new Map<string, ChangeHandler>();

  register(handler: ChangeHandler): void {
    for (const type of handler.entityTypes) {
      if (this.handlers.has(type)) throw new Error(`Change handler for "${type}" registered twice`);
      this.handlers.set(type, handler);
    }
  }

  handlerFor(entityType: string): ChangeHandler | undefined {
    return this.handlers.get(entityType);
  }
}

/** Modules' own submissions (stock locations, merchants, items, …): stored as given. */
@Injectable()
export class ChangeRequestSubmitterService implements ChangeRequestSubmitter {
  constructor(@Inject(CHANGE_REQUEST_STORE) private readonly store: ChangeRequestStore) {}

  submit(change: ChangeSubmission): Promise<SubmittedChange> {
    return this.store.create({
      entityType: change.entityType,
      entityId: change.entityId,
      changeType: change.changeType,
      payload: typeof change.payload === 'string' ? change.payload : JSON.stringify(change.payload),
      createdById: change.createdById,
    });
  }

  hasPending(entityType: string, entityId: string): Promise<boolean> {
    return this.store.hasPending(entityType, entityId);
  }
}

/** Eligibility lists and provisioned data: the screens take workbooks up to 10 MB. */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const ACTION_FOR: Record<string, 'create' | 'update' | 'delete'> = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
};

/**
 * Generic submission (POST /change-requests, from the settings, tax and scoring
 * screens): entity-level permission check, the handler's validation and
 * pending state, sanitising, the audit record.
 */
@Injectable()
export class SubmitChangeRequestUseCase {
  constructor(
    @Inject(CHANGE_REQUEST_STORE) private readonly store: ChangeRequestStore,
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    @Inject(CHANGE_REQUEST_FILES) private readonly files: ChangeRequestFiles,
    private readonly audit: BusinessAudit,
  ) {}

  /**
   * An upload's file goes to the file table; the payload keeps a reference to
   * it. Only an .xlsx workbook is taken (by its content, not its name), under a
   * name rebuilt from its type.
   */
  private async storeFile(actor: GebeyaActor, entityType: string, payload: string) {
    const file = uploadFileOf(entityType, payload);
    if (!file) return payload;
    const content = decodeBase64(file.base64);
    const upload = content
      ? checkUpload({ bytes: content, name: file.fileName, allowed: ['xlsx'], maxBytes: MAX_UPLOAD_BYTES })
      : ({ ok: false, message: 'The file could not be read.' } as const);
    if (!upload.ok) throw badRequest(upload.message);
    const fileId = await this.files.save({
      fileName: upload.name,
      content: content!,
      createdById: actor.id,
    });
    return withStoredFile(payload, fileId, upload.size, upload.name);
  }

  async execute(
    actor: GebeyaActor,
    input: { entityType: string; entityId?: string; changeType: string; payload: string },
  ) {
    const requiredAction = ACTION_FOR[input.changeType];
    if (!requiredAction) throw badRequest('Invalid change type');
    if (!actor.canEntity(input.entityType, requiredAction)) {
      throw forbidden('Not authorized to perform this action');
    }
    // The handler may rebuild the payload (e.g. the entity's current state from the database).
    const rebuilt = await this.handlers.handlerFor(input.entityType)?.onSubmit?.(input, actor);
    const payload = await this.storeFile(
      actor,
      input.entityType,
      typeof rebuilt === 'string' ? rebuilt : input.payload,
    );

    const created = await this.store.create({
      entityType: input.entityType,
      entityId: input.entityId,
      changeType: input.changeType,
      payload: sanitizeForStorage(input.entityType, payload),
      createdById: actor.id,
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'CHANGE_REQUEST_CREATED',
      entity: input.entityType,
      entityId: input.entityId,
      details: { changeRequestId: created.id, changeType: input.changeType },
    });
    return created;
  }
}

/**
 * Approve or reject a pending change (gebeya/src/app/api/approvals POST).
 * The maker can never decide their own change; a rejection needs a reason; the
 * change is claimed first so two checkers cannot apply it twice.
 */
@Injectable()
export class DecideChangeRequestUseCase {
  private readonly logger = new Logger('ChangeRequests');

  constructor(
    @Inject(CHANGE_REQUEST_STORE) private readonly store: ChangeRequestStore,
    @Inject(CHANGE_HANDLERS) private readonly handlers: ChangeHandlerRegistry,
    private readonly audit: BusinessAudit,
  ) {}

  async execute(
    actor: GebeyaActor,
    input: { changeId: string; approved: boolean; rejectionReason?: string },
    client: { ipAddress: string; userAgent: string },
  ): Promise<{ success: true }> {
    const change = await this.store.find(input.changeId);
    if (!change) throw notFound('Change request not found.');
    if (change.createdById === actor.id) {
      throw forbidden('You cannot approve or reject your own changes.');
    }
    // A checker decides the changes of their own approvals screen only (the
    // original accepted any of the four checker flags for every kind of change).
    if (!actor.can(checkerModuleFor(change.entityType), 'update')) {
      throw forbidden('You are not authorized to decide this kind of change.');
    }
    if (change.status !== 'PENDING') throw conflict('This change has already been processed.');
    if (!input.approved && !input.rejectionReason) {
      throw badRequest('A reason is required for rejection.');
    }
    if (!(await this.store.claim(change))) {
      throw conflict('This change has already been processed.');
    }

    const ctx: ChangeActorContext = { actorId: actor.id, ...client };
    const handler = this.handlers.handlerFor(change.entityType);

    if (input.approved) {
      if (!handler) {
        this.logger.error({ entityType: change.entityType }, 'No change handler registered');
        throw gebeyaError(500, `Unsupported change type: ${change.entityType}`);
      }
      await handler.apply(change, ctx);
      await this.store.markApproved(change.id, actor.id);
      await this.audit.log({
        actorId: actor.id,
        action: 'CHANGE_APPROVED',
        entity: change.entityType,
        entityId: change.entityId ?? undefined,
        details: { changeId: change.id },
      });
    } else {
      const reason = input.rejectionReason!;
      await this.store.markRejected(change.id, actor.id, reason);
      await handler?.onReject?.(change, ctx);
      await this.audit.log({
        actorId: actor.id,
        action: 'CHANGE_REJECTED',
        entity: change.entityType,
        entityId: change.entityId ?? undefined,
        details: { changeId: change.id, reason },
      });
    }
    return { success: true };
  }
}

/** The approval screens' lists and detail views (the original server pages' queries). */
@Injectable()
export class ChangeRequestQueries {
  constructor(
    @Inject(CHANGE_REQUEST_STORE) private readonly store: ChangeRequestStore,
    @Inject(CHANGE_REQUEST_FILES) private readonly files: ChangeRequestFiles,
  ) {}

  /** Approvals screen: providers, products, tax, scoring, settings, … */
  async general() {
    const changes = await this.store.listPending({
      excludeEntityTypes: GENERAL_EXCLUDED_ENTITY_TYPES,
    });
    const providerNames = await this.store.providerNames(
      changes.map((c) => generalProviderId(c.payload)).filter((id): id is string => !!id),
    );
    return changes.map((change) => {
      const payload = sanitizeForList(change.entityType, change.payload);
      return {
        ...change,
        payload,
        ...describeGeneralChange({ ...change, payload }, providerNames),
      };
    });
  }

  async generalDetail(id: string) {
    const change = await this.store.findWithCreator(id);
    if (!change) throw notFound('Change not found');
    // Reversals, payments and merchant changes have screens (and checker flags) of their own.
    if (checkerModuleFor(change.entityType) !== 'approvals') {
      throw badRequest('This change is not on the approvals screen');
    }
    let payload = sanitizeKeepFiles(change.payload);
    // The checker downloads an upload's file from the detail page.
    const fileId = storedFileId(payload);
    const file = fileId ? await this.files.content(fileId) : null;
    if (file) payload = withFileContent(payload, file.toString('base64'));
    let entityName = change.entityId || 'N/A';
    let providerName: string | undefined;
    try {
      const data = JSON.parse(payload) as Record<string, Record<string, unknown> | undefined>;
      const target = data['created'] || data['updated'] || data['original'];
      if (target) {
        entityName = (target['name'] as string) || change.entityId || 'Unnamed';
        const pId = target['providerId'] as string | undefined;
        if (pId) {
          providerName = (await this.store.providerNames([pId])).get(pId);
        } else if (change.entityType === 'LoanProvider') {
          providerName = target['name'] as string;
        } else if (change.entityType === 'ScoringRules' && change.entityId) {
          providerName = (await this.store.providerNames([change.entityId])).get(change.entityId);
        } else if (change.entityType === 'DataProvisioningUpload') {
          const config = target['config'] as { id?: string } | undefined;
          const cfgId = (target['configId'] as string) || config?.id || change.entityId;
          const providerId = cfgId ? await this.store.providerIdOfConfig(String(cfgId)) : null;
          if (providerId) providerName = (await this.store.providerNames([providerId])).get(providerId);
        }
      }
    } catch {
      // unparsable payloads are shown as stored
    }
    const ids = collectProviderIds(payload);
    if (ids.length) payload = replaceProviderIds(payload, await this.store.providerNames(ids));
    return {
      ...change,
      payload,
      entityName,
      providerName,
      createdAt: change.createdAt.toISOString(),
      updatedAt: change.updatedAt.toISOString(),
    };
  }

  /** Reversal approvals screen. */
  async reversals() {
    const changes = await this.store.listPending({ entityTypes: REVERSAL_ENTITY_TYPES });
    const providerNames = await this.store.providerNames(
      changes.map((c) => reversalProviderId(c.payload)).filter((id): id is string => !!id),
    );
    return changes.map((change) => ({
      ...change,
      ...describeReversalChange(change, providerNames, 'list'),
    }));
  }

  async reversalDetail(id: string) {
    const change = await this.store.findWithCreator(id);
    if (!change) throw notFound('Change not found');
    if (!(REVERSAL_ENTITY_TYPES as readonly string[]).includes(change.entityType)) {
      throw badRequest('This is not a reversal approval request');
    }
    let payload = sanitizeKeepFiles(change.payload);
    const keys = ['providerId', 'originalProviderId'];
    const ids = collectProviderIds(payload, keys);
    const names = await this.store.providerNames(ids);
    const described = describeReversalChange({ ...change, payload }, names, 'detail');
    if (ids.length) payload = replaceProviderIds(payload, names, keys);
    return {
      ...change,
      payload,
      ...described,
      createdAt: change.createdAt.toISOString(),
      updatedAt: change.updatedAt.toISOString(),
    };
  }

  /** Payment approvals screen (10 per page, newest first). */
  async payments(page: number) {
    const pageSize = 10;
    const [total, changes] = await Promise.all([
      this.store.countPending(PAYMENT_ENTITY_TYPES),
      this.store.listPending({
        entityTypes: PAYMENT_ENTITY_TYPES,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return {
      data: changes.map((change) => ({ ...change, ...describePaymentChange(change) })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  /** Merchants approvals screen. */
  async merchants() {
    const changes = await this.store.listPending({ entityTypes: MERCHANT_ENTITY_TYPES });
    return changes.map((c) => ({
      ...c,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      createdBy: { id: c.createdBy.id, fullName: c.createdBy.fullName, email: c.createdBy.email },
    }));
  }

  async merchantDetail(id: string) {
    const change = await this.store.findWithCreator(id);
    if (!change) throw notFound('Change not found.');
    if (!(MERCHANT_ENTITY_TYPES as readonly string[]).includes(change.entityType)) {
      throw badRequest('This is not a merchant approval request');
    }
    return {
      id: change.id,
      entityType: change.entityType,
      entityId: change.entityId,
      changeType: change.changeType,
      payload: sanitizeKeepFiles(change.payload),
      status: change.status,
      rejectionReason: change.rejectionReason,
      createdAt: change.createdAt.toISOString(),
      updatedAt: change.updatedAt.toISOString(),
      createdBy: { id: change.createdBy.id, fullName: change.createdBy.fullName, email: change.createdBy.email },
      entityName: merchantEntityName(change.payload),
    };
  }

  /**
   * One change with its maker and checker (settings screens' change viewer), for
   * readers of the approvals queue that lists it (`mayRead(module)`): the
   * general approvals flags do not open a reversal, payment or merchant change.
   */
  async raw(id: string, mayRead: (module: string) => boolean) {
    const record = await this.store.find(id);
    if (!record) throw notFound('Not found');
    if (!mayRead(checkerModuleFor(record.entityType))) throw forbidden('Forbidden');
    const change = await this.store.findWithUsers(id);
    if (!change) throw notFound('Not found');
    return change;
  }

  mineForMerchantPortal(userId: string) {
    return this.store.listMineForMerchantPortal(userId);
  }
}
