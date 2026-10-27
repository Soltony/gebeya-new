/**
 * The super-app token a borrower connected with. The payment gateway is called
 * with it on the borrower's behalf, so it is kept server-side for the life of
 * the borrower session (previously it rode in a signed cookie).
 */
export interface BorrowerCredentialVault {
  save(sessionId: string, superAppToken: string, ttlSeconds: number): Promise<void>;
  find(sessionId: string): Promise<string | null>;
  delete(sessionId: string): Promise<void>;
}
export const BORROWER_CREDENTIALS = Symbol('BorrowerCredentialVault');
