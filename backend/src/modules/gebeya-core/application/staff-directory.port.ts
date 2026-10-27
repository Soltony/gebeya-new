/** Contact details of a staff account (never credentials). */
export interface StaffMember {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  roleName: string;
  loanProviderId: string | null;
  branchId: string | null;
  merchantId: string | null;
}

/** Looks up staff accounts for display names and notifications. */
export interface StaffDirectory {
  find(id: string): Promise<StaffMember | null>;
  /** Display name as the original application recorded it: full name, else e-mail. */
  displayName(id: string): Promise<string>;
  /** The account registered with this phone number (users sign in with their phone). */
  idByPhoneNumber(phoneNumber: string): Promise<string | null>;
}

export const STAFF_DIRECTORY = Symbol('StaffDirectory');
