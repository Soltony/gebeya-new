/**
 * The super app's token validation API (TOKEN_VALIDATION_API_URL): answers who
 * the bearer of a super-app token is. Failures are thrown as Gebeya errors with
 * the status and message the connect screen showed before.
 */
export interface SuperAppIdentity {
  /** `authorization` is the header value as received ("Bearer <token>"). */
  verify(authorization: string): Promise<{ phone: string }>;
}
export const SUPER_APP_IDENTITY = Symbol('SuperAppIdentity');
