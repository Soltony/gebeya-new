import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';

/**
 * Reversals of the original application, moved unchanged
 * (infrastructure/scripts): the reversal screen's data and the maker's
 * reverse / cancel requests (applied on approval by ReversalChangeHandler).
 */
export interface ReversalHandlers {
  list: RouteHandler;
  requestReversal: RouteHandler;
  requestCancellation: RouteHandler;
}
export const REVERSAL_HANDLERS = Symbol('ReversalHandlers');
