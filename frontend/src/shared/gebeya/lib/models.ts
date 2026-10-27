/**
 * The database records Gebeya's screens received from their server pages
 * (originally the Prisma client's model types). Only the scalar fields; the
 * browser never sees a password hash or an MFA secret.
 */

export interface PendingChange {
  id: string;
  entityType: string;
  entityId: string | null;
  changeType: string;
  payload: string;
  status: string;
  createdById: string;
  approvedById: string | null;
  approvedAt: Date | null;
  rejectionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface User {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  passwordChangeRequired: boolean;
  status: string;
  roleId: string;
  loanProviderId: string | null;
  branchId: string | null;
  merchantId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Tax {
  id: string;
  name: string | null;
  rate: number;
  /** JSON string, e.g. ["serviceFee", "interest", "penalty"]. */
  appliedTo: string;
  /** Deducted upfront from the principal before disbursement. */
  isInclusive: boolean;
  status: string;
}
