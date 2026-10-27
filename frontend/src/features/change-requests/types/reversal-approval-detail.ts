import type { PendingChange } from '@/shared/gebeya/lib/models';

/** One pending reversal or cancellation (gebeya/src/app/admin/reversal-approvals/[id]/page.tsx). */
export type PendingChangeWithDetails = PendingChange & {
  createdBy: {
    id: string;
    fullName: string;
    email: string;
    phoneNumber: string;
    roleId: string;
    loanProviderId: string | null;
    status: string;
    passwordChangeRequired: boolean;
    createdAt: Date;
  };
  entityName: string;
  providerName?: string | null;
};
