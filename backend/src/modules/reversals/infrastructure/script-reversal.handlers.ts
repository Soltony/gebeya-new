import { Injectable } from '@nestjs/common';
import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { ReversalHandlers } from '../application/reversal-handlers.port.js';
import { reversalCancelRoute } from './scripts/reversal-cancel.route.js';
import { reversalReverseRoute } from './scripts/reversal-reverse.route.js';
import { reversalsRoute } from './scripts/reversals.route.js';

/** The moved reversal route handlers, bound to this backend. */
@Injectable()
export class ScriptReversalHandlers implements ReversalHandlers {
  readonly list: RouteHandler;
  readonly requestReversal: RouteHandler;
  readonly requestCancellation: RouteHandler;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('Reversals');
    this.list = reversalsRoute(deps).GET;
    this.requestReversal = reversalReverseRoute(deps).POST;
    this.requestCancellation = reversalCancelRoute(deps).POST;
  }
}
