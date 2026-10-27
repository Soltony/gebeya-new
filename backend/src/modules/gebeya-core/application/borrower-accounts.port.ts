/**
 * Phone ⇄ bank account links (gebeya/src/lib/account-utils.ts). A borrower who
 * changed phone number keeps their history: every lookup by borrower goes
 * through all phone numbers linked to the same account(s).
 */
export interface BorrowerAccounts {
  /** All phone numbers sharing an account with this one (at least the phone itself). */
  phoneNumbersForAccount(phoneNumber: string): Promise<string[]>;
  /** The account the borrower selected as active, if any. */
  activeAccountNumber(phoneNumber: string): Promise<string | null>;
}
export const BORROWER_ACCOUNTS = Symbol('BorrowerAccounts');
