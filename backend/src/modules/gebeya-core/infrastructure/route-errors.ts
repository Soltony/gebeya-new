import { Logger } from '@nestjs/common';
import type { ZodError } from 'zod';
import { NextResponse } from './route-script.js';

/** gebeya/src/lib/error-utils.ts, for the moved route handlers. */
const logger = new Logger('GebeyaApi');

export function validationErrorResponse(err: ZodError) {
  // Return only the validation issues; do not include stacks or internal messages
  return NextResponse.json({ error: 'Invalid request', issues: err.issues }, { status: 400 });
}

export function handleApiError(err: unknown, context?: { operation?: string; info?: unknown }) {
  const prefix = context?.operation ? `[${context.operation}] ` : '';
  logger.error({ err, info: context?.info }, `${prefix}API error`);
  // For clients, return a generic message that does not expose internals
  return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
}

export function badRequest(message = 'Bad Request') {
  return NextResponse.json({ error: message }, { status: 400 });
}
