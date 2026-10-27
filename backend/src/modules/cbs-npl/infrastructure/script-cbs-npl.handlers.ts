import { Injectable } from '@nestjs/common';
import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { CbsNplHandlers, CbsNplJobs } from '../application/cbs-npl.ports.js';
import { cbsCreditNotificationRoute } from './scripts/cbs-credit-notification.route.js';
import { cbsNotificationRetryRoute } from './scripts/cbs-notification-retry.route.js';
import { cbsNotificationsRoute } from './scripts/cbs-notifications.route.js';
import { cbsNplDeleteRoute } from './scripts/cbs-npl-delete.route.js';
import { cbsNplStaleRoute } from './scripts/cbs-npl-stale.route.js';
import { cbsNplUploadRoute } from './scripts/cbs-npl-upload.route.js';
import { cbsNplScript } from './scripts/cbs-npl.script.js';

/** The moved CBS NPL route handlers, bound to this backend. */
@Injectable()
export class ScriptCbsNplHandlers implements CbsNplHandlers {
  readonly notifications: RouteHandler;
  readonly creditNotification: RouteHandler;
  readonly retryNotification: RouteHandler<{ id: string }>;
  readonly deleteAccounts: RouteHandler;
  readonly deletions: RouteHandler;
  readonly staleAccounts: RouteHandler;
  readonly uploadNow: RouteHandler;
  readonly uploads: RouteHandler;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('CbsNpl');
    this.notifications = cbsNotificationsRoute(deps).GET;
    this.creditNotification = cbsCreditNotificationRoute(deps).POST;
    this.retryNotification = cbsNotificationRetryRoute(deps).POST;
    const deletions = cbsNplDeleteRoute(deps);
    this.deleteAccounts = deletions.POST;
    this.deletions = deletions.GET;
    this.staleAccounts = cbsNplStaleRoute(deps).GET;
    const uploads = cbsNplUploadRoute(deps);
    this.uploadNow = uploads.POST;
    this.uploads = uploads.GET;
  }
}

/** The CBS NPL jobs of the original worker (upload and retry sweep). */
@Injectable()
export class ScriptCbsNplJobs implements CbsNplJobs {
  private readonly cbs: ReturnType<typeof cbsNplScript>;

  constructor(scripts: ScriptDepsFactory) {
    this.cbs = cbsNplScript(scripts.create('CbsNplJobs'));
  }

  upload() {
    return this.cbs.uploadNplListToCbs({ source: 'SCHEDULED' });
  }

  retrySweep() {
    return this.cbs.retryFailedCreditNotificationsOnce();
  }
}
