import type { PendingChange, User } from '@/shared/gebeya/lib/models';

/** A pending payment resolution (gebeya/src/app/admin/pending-payment-approvals/page.tsx). */
export type PendingPaymentApproval = PendingChange & {
  createdBy: Pick<
    User,
    | 'id'
    | 'fullName'
    | 'email'
    | 'phoneNumber'
    | 'roleId'
    | 'loanProviderId'
    | 'status'
    | 'createdAt'
  >;
  entityName: string;
  providerName?: string;
  /** What approving does, e.g. "Mark Order Payment Paid". */
  requestLabel: string;
};

export type PaginatedPendingPaymentApprovals = {
  data: PendingPaymentApproval[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};
