/**
 * Gebeya maker–checker (the `PendingChange` workflow). Modules submit a change
 * for one entity; it takes effect only when a different user approves it in
 * the change-requests module, which applies it with the handler registered for
 * its entity type.
 *
 * Payload conventions (unchanged from the original application):
 *   CREATE  { created: {...} }
 *   UPDATE  { original: {...}, updated: {...} }
 *   DELETE  { original: {...} }
 */
export type ChangeType = 'CREATE' | 'UPDATE' | 'DELETE';

export interface ChangeSubmission {
  entityType: string;
  entityId?: string | null;
  changeType: ChangeType;
  payload: unknown;
  createdById: string;
}

export interface SubmittedChange {
  id: string;
  entityType: string;
  entityId: string | null;
  changeType: string;
  payload: string;
  status: string;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChangeRequestSubmitter {
  submit(change: ChangeSubmission): Promise<SubmittedChange>;
  /** A PENDING change already exists for this entity. */
  hasPending(entityType: string, entityId: string): Promise<boolean>;
}

export const CHANGE_REQUESTS = Symbol('ChangeRequestSubmitter');
