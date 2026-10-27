import type { PendingChange, User } from '@/shared/gebeya/lib/models';

/** A pending provider / product / tax / scoring / settings change (gebeya/src/app/admin/approvals/page.tsx). */
export type PendingChangeWithDetails = PendingChange & {
  createdBy: User;
  entityName: string;
  providerName?: string;
};
