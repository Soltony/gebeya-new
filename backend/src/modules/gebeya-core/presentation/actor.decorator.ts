import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { AuthenticationError } from '#core/domain/errors/app-error.js';
import { toBorrowerContext, type BorrowerContext } from '../application/borrower-context.js';
import { toGebeyaActor, type GebeyaActor } from '../application/gebeya-actor.js';

/** Injects the signed-in staff member as a GebeyaActor (role, scope, module flags). */
export const Actor = createParamDecorator((_: unknown, ctx: ExecutionContext): GebeyaActor => {
  const principal = ctx.switchToHttp().getRequest<Request>().principal;
  if (!principal) throw new AuthenticationError();
  return toGebeyaActor(principal);
});

/** Client IP and user agent as the original routes recorded them in audit details. */
export interface ClientMeta {
  ipAddress: string;
  userAgent: string;
}

export const Client = createParamDecorator((_: unknown, ctx: ExecutionContext): ClientMeta => {
  const req = ctx.switchToHttp().getRequest<Request>();
  const forwarded = req.headers['x-appcore-client-ip'];
  const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded) || req.ip || 'N/A';
  const ua = req.headers['x-appcore-client-ua'] ?? req.headers['user-agent'];
  return { ipAddress: ip, userAgent: (Array.isArray(ua) ? ua[0] : ua) || 'N/A' };
});

/** Injects the borrower of a mini-app request (only on @BorrowerAccess() endpoints). */
export const Borrower = createParamDecorator((_: unknown, ctx: ExecutionContext): BorrowerContext => {
  const principal = ctx.switchToHttp().getRequest<Request>().principal;
  if (!principal) throw new AuthenticationError();
  return toBorrowerContext(principal);
});
