import type { SubmittedChange } from '#modules/gebeya-core/application/change-request.port.js';
import type { GebeyaActor } from '#modules/gebeya-core/application/gebeya-actor.js';

/** A PendingChange row. */
export type PendingChangeRecord = SubmittedChange & {
  approvedById: string | null;
  approvedAt: Date | null;
  rejectionReason: string | null;
};

export interface ChangeActorContext {
  actorId: string;
  ipAddress: string;
  userAgent: string;
}

/**
 * What a business module does with changes to its entity types. Modules
 * register handlers at start-up (AppCore handler-registry pattern); the
 * change-requests module calls them when a change is submitted, approved or
 * rejected.
 */
export interface ChangeHandler {
  readonly entityTypes: readonly string[];
  /**
   * Generic submissions (POST /change-requests) only: validate the payload and
   * put the entity in its pending state (e.g. a provider becomes PENDING_APPROVAL).
   * `actor` is the maker. Throw an AppError to refuse the submission. Return a
   * payload to store it in place of the maker's: one rebuilt by the server,
   * e.g. with the entity's state before the change read from the database
   * rather than taken from the maker's browser.
   */
  onSubmit?(
    change: {
      entityType: string;
      entityId?: string | null;
      changeType: string;
      payload: string;
    },
    actor: GebeyaActor,
  ): Promise<string | void>;
  /** Applies an approved change. */
  apply(change: PendingChangeRecord, ctx: ChangeActorContext): Promise<void>;
  /**
   * Undoes what the pending request held, for every rejected change: restores
   * an edited entity's original status (handlers skip CREATEs, which have no
   * entity yet), or frees what a submitted request reserved (a payout batch's
   * commissions).
   */
  onReject?(change: PendingChangeRecord, ctx: ChangeActorContext): Promise<void>;
}

export interface ChangeHandlerRegistry {
  register(handler: ChangeHandler): void;
  handlerFor(entityType: string): ChangeHandler | undefined;
}
export const CHANGE_HANDLERS = Symbol('ChangeHandlerRegistry');

export interface ChangeCreator {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  roleId: string;
  loanProviderId: string | null;
  status: string;
  passwordChangeRequired: boolean;
  createdAt: Date;
}

export type PendingChangeWithCreator = PendingChangeRecord & { createdBy: ChangeCreator };

export interface ChangeRequestStore {
  create(data: {
    entityType: string;
    entityId?: string | null;
    changeType: string;
    payload: string;
    createdById: string;
  }): Promise<SubmittedChange>;
  find(id: string): Promise<PendingChangeRecord | null>;
  findWithCreator(id: string): Promise<PendingChangeWithCreator | null>;
  findWithUsers(id: string): Promise<unknown>;
  listPending(filter: {
    entityTypes?: readonly string[];
    excludeEntityTypes?: readonly string[];
    skip?: number;
    take?: number;
  }): Promise<PendingChangeWithCreator[]>;
  countPending(entityTypes: readonly string[]): Promise<number>;
  /** The submitter's own merchant-portal changes (PENDING or REJECTED). */
  listMineForMerchantPortal(userId: string): Promise<unknown[]>;
  hasPending(entityType: string, entityId: string): Promise<boolean>;
  /**
   * Claims a PENDING change for one decision: true for exactly one caller even
   * when two checkers decide at the same moment (status stays PENDING until the
   * decision is recorded).
   */
  claim(change: PendingChangeRecord): Promise<boolean>;
  markApproved(id: string, approvedById: string): Promise<void>;
  markRejected(id: string, approvedById: string, reason: string): Promise<void>;
  providerNames(ids: readonly string[]): Promise<Map<string, string>>;
  providerIdOfConfig(configId: string): Promise<string | null>;
}
export const CHANGE_REQUEST_STORE = Symbol('ChangeRequestStore');

/**
 * Files sent with change requests (uploads), kept out of the JSON payload: the
 * payload carries `created.fileId`. Handlers read the file when they apply it.
 */
export interface ChangeRequestFiles {
  save(file: { fileName: string; content: Buffer; createdById: string }): Promise<string>;
  content(id: string): Promise<Buffer | null>;
}
export const CHANGE_REQUEST_FILES = Symbol('ChangeRequestFiles');
