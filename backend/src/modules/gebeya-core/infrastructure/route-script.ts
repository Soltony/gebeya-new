import { Logger } from '@nestjs/common';

/**
 * The `next/server` names the moved route handlers import, mapped onto the
 * handler contract (gebeya-core/application/handler-response.ts).
 */
export {
  HandlerResponse as NextResponse,
  routeContext,
  type HandlerRequest as NextRequest,
  type RouteContext,
} from '../application/handler-response.js';

const logger = new Logger('After');

/**
 * Next.js `after()`: work that runs once the response is on its way. It runs
 * on the next tick here; failures are logged, never thrown.
 */
export function after(task: () => unknown): void {
  setImmediate(() => {
    Promise.resolve()
      .then(task)
      .catch((error: unknown) => logger.error({ err: error }, 'Deferred task failed'));
  });
}
