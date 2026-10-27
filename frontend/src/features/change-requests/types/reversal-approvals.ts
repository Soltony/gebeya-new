import type { PendingChange, User } from '@/shared/gebeya/lib/models';

/** A pending reversal or cancellation request (gebeya/src/app/admin/reversal-approvals/page.tsx). */
export type PendingReversalApproval = PendingChange & {
  createdBy: Pick<
    User,
    | 'id'
    | 'fullName'
    | 'email'
    | 'phoneNumber'
    | 'roleId'
    | 'loanProviderId'
    | 'status'
    | 'passwordChangeRequired'
    | 'createdAt'
  >;
  entityName: string;
  providerName?: string;
};
