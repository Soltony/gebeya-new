import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';

/** NIB USSD push endpoints the bank calls (moved unchanged, infrastructure/scripts). */
export interface NibPushHandlers {
  callback: RouteHandler;
  publicKey: RouteHandler;
}
export const NIB_PUSH_HANDLERS = Symbol('NibPushHandlers');

/** Settles pushes whose callback never came (30 min – 24 h old) and tells Telegram customers. */
export interface NibPushReconciler {
  reconcileOnce(): Promise<{ scanned: number; changed: number; byStatus: Record<string, number> }>;
}
export const NIB_PUSH_RECONCILER = Symbol('NibPushReconciler');
