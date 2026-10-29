import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { AuthenticationError } from '#core/domain/errors/app-error.js';

/** The web shopper of a request: the phone number their one-time code verified. */
export interface ShopperContext {
  /** 251XXXXXXXXX — the customer's borrower id. */
  phone: string;
  sessionId: string;
}

/** Injects the shopper (only on @ShopperAccess() endpoints). */
export const Shopper = createParamDecorator((_: unknown, ctx: ExecutionContext): ShopperContext => {
  const principal = ctx.switchToHttp().getRequest<Request>().principal;
  const phone = principal?.attributes.phone;
  if (!principal || !phone) throw new AuthenticationError();
  return { phone, sessionId: principal.sessionId };
});
