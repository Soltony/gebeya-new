/** One pending merchant / item / discount / location change (gebeya/src/app/admin/merchants-approvals/[id]/page.tsx). */
export type MerchantPendingChangeWithDetails = {
  id: string;
  entityType: string;
  entityId: string | null;
  changeType: string;
  payload: string;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: string;
    fullName: string | null;
    email: string | null;
  } | null;
  entityName: string;
};
