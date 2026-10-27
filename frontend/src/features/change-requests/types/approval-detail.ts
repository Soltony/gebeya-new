import type { PendingChange } from '@/shared/gebeya/lib/models';

/** One pending change with its maker (gebeya/src/app/admin/approvals/[id]/page.tsx). */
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
