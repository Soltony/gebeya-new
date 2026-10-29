import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AppConfig } from '#config/app-config.js';
import { APP_CONFIG } from '#config/config.module.js';
import {
  SESSION_TERMINATOR,
  type SessionTerminator,
} from '#core/application/ports/session-terminator.port.js';
import { SMS_SENDER, type SmsSender } from '#core/application/ports/sms.port.js';
import type { PrismaClient } from '#generated/prisma/client.js';
import { RequestContext } from '#core/infrastructure/context/request-context.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import { BORROWER_ROLE } from '#modules/authorization/domain/permission-catalogue.js';
import { toBorrowerContext } from '../application/borrower-context.js';
import {
  BORROWER_CREDENTIALS,
  type BorrowerCredentialVault,
} from '../application/borrower-credentials.port.js';
import { BORROWER_ACCOUNTS, type BorrowerAccounts } from '../application/borrower-accounts.port.js';
import { BusinessAudit, type BusinessAuditEntry } from '../application/business-audit.js';
import { BusinessClock } from '../application/business-clock.js';
import {
  DISBURSEMENT_SWITCH,
  type DisbursementSwitch,
} from '../application/disbursement-switch.port.js';
import { AuditLogFacade } from './audit-log.facade.js';
import {
  MiniAppAuthError,
  parseRolePermissions,
  type MiniAppAuthContext,
  type ScriptSessionApi,
  type ScriptUser,
} from './script-session.js';

type LogArgs = unknown[];

/** `console` as the moved scripts use it, written to the structured log instead. */
export interface ScriptConsole {
  log(...args: LogArgs): void;
  info(...args: LogArgs): void;
  warn(...args: LogArgs): void;
  error(...args: LogArgs): void;
  debug(...args: LogArgs): void;
}

export interface ScriptLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  debug(message: string): void;
}

/**
 * The Gebeya settings the moved scripts read from `process.env`, under their
 * original names (validated at startup by the env schema). Nothing else of the
 * process environment is visible to them.
 */
const SCRIPT_ENV_KEYS = [
  'NODE_ENV',
  'COMPANY_NAME',
  'CALLBACK_URL',
  'NIB_PAYMENT_URL',
  'NIB_PAYMENT_KEY',
  'TOKEN_VALIDATION_API_URL',
  'ALLOW_MINIAPP_BYPASS',
  'DEV_BORROWER_ID',
  'DATA_FIX_TOKEN',
  'EXTERNAL_API_URL',
  'EXTERNAL_API_USERNAME',
  'EXTERNAL_API_PASSWORD',
  'EXTERNAL_CUSTOMER_INFO_URL',
  'EXTERNAL_STATEMENT_URL',
  'EXTERNAL_CUSTOMER_STATEMENT_URL',
  'EXTERNAL_DISBURSEMENT_URL',
  'EXTERNAL_DISTRIBUTION_URL',
  'FORCE_PROVIDER_ID',
  'CUSTOMER_DATA_API_URL',
  'CUSTOMER_DATA_API_USERNAME',
  'CUSTOMER_DATA_API_PASSWORD',
  'STATEMENT_FIGURES_ENABLED',
  'STATEMENT_OPENING_BALANCE',
  'STATEMENT_FETCH_CONCURRENCY',
  'STATEMENT_FETCH_QUEUE',
  'SMS_URL',
  'CBS_NPL_BASE_URL',
  'CBS_NPL_AUTH_TOKEN',
  'CBS_NPL_USERNAME',
  'CBS_NPL_PASSWORD',
  'CBS_NPL_INBOUND_TOKEN',
  'CBS_DEFAULT_PROVIDER_ID',
  'CBS_NPL_TIMEOUT_MS',
  'CBS_NPL_BULK_MAX_ACCOUNTS',
  'NPL_RETRY_INTERVAL_MINUTES',
  'NPL_RETRY_MAX_ATTEMPTS',
  'NPL_RETRY_MAX_AGE_HOURS',
  'NPL_RETRY_BATCH_SIZE',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_BOT_USERNAME',
  'TELEGRAM_MINIAPP_SHORT_NAME',
  'TELEGRAM_MINIAPP_URL',
  'TELEGRAM_UPDATE_MODE',
  'TELEGRAM_WEBHOOK_URL',
  'TELEGRAM_WEBHOOK_SECRET',
  'TELEGRAM_API_BASE_URL',
  'TELEGRAM_INIT_DATA_MAX_AGE_SECONDS',
  'TELEGRAM_SUPPORT_TEXT',
  'TELEGRAM_DEV_BYPASS_USER_ID',
  'NIB_PUSH_BASE_URL',
  'NIB_PUSH_USERNAME',
  'NIB_PUSH_PASSWORD',
  'NIB_PUSH_COMPANY',
  'NIB_PUSH_CALLBACK_USERNAME',
  'NIB_PUSH_CALLBACK_PASSWORD',
  'NIB_PUSH_SERVER_PRIVATE_KEY',
  'NIB_PUSH_CHECKSUM',
  'NIB_PUSH_BANK_PUBLIC_KEY',
  'NIB_PUSH_RECONCILE_INTERVAL_MINUTES',
  'NIB_PUSH_TRANSFER_TIMEOUT_SECONDS',
  'NIB_PUSH_STATUS_TIMEOUT_SECONDS',
  'YAGOUTPAY_API_URL',
  'YAGOUTPAY_MERCHANT_ID',
  'YAGOUTPAY_ENCRYPTION_KEY',
  'YAGOUTPAY_AGGREGATOR_ID',
  'YAGOUTPAY_WALLETS',
  'YAGOUTPAY_PG_ID',
  'YAGOUTPAY_PAYMODE',
  'YAGOUTPAY_SCHEME_ID',
  'YAGOUTPAY_TIMEOUT_SECONDS',
  'YAGOUTPAY_CUSTOMER_EMAIL',
  'YAGOUTPAY_PHONE_FORMAT',
] as const;

/** Only the SCRIPT_ENV_KEYS (and NEXT_PUBLIC_APP_URL) are ever present. */
export type ScriptEnv = Readonly<Record<string, string | undefined>>;

export type ScriptFetchResponse = Omit<Response, 'json'> & {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- DOM typing of Body.json()
  json(): Promise<any>;
};

/** Outbound calls of the moved scripts are bounded (the original had no timeout). */
const SCRIPT_FETCH_TIMEOUT_MS = 60_000;

/**
 * What the transaction scripts moved from the original application receive in
 * place of its module singletons (`prisma`, `createAuditLog`, `getAsOfDate`,
 * `logger`, `console`, `process.env`, ...). The scripts' code is otherwise unchanged.
 */
export interface ScriptDeps extends ScriptSessionApi {
  /** Root client (outside any ambient transaction), like gebeya/src/lib/prisma.ts. */
  prisma: PrismaClient;
  /** gebeya/src/lib/audit-log.ts — never throws. */
  createAuditLog(entry: BusinessAuditEntry): Promise<void>;
  newAuditCorrelationId(): string;
  auditExternalApiRequest: BusinessAudit['externalRequest'];
  auditExternalApiResponse: BusinessAudit['externalResponse'];
  auditExternalApiError: BusinessAudit['externalError'];
  /** gebeya/src/lib/date-utils.ts — start of the effective business day. */
  getAsOfDate(): Date;
  getServerAsOfDate(): Date;
  /** gebeya/src/lib/logger.ts */
  logger: ScriptLogger;
  console: ScriptConsole;
  /** gebeya/src/lib/sms.ts default export. */
  sendSms: SmsSender['send'];
  /** gebeya/src/lib/account-utils.ts */
  getPhoneNumbersForAccount: BorrowerAccounts['phoneNumbersForAccount'];
  getActiveAccountNumber: BorrowerAccounts['activeAccountNumber'];
  /** `process.env` of the original scripts (Gebeya settings only). */
  env: ScriptEnv;
  /** Global fetch with a default timeout (`json()` typed as the DOM typings had it). */
  fetch: (input: string | URL, init?: RequestInit) => Promise<ScriptFetchResponse>;
  /** gebeya/src/lib/session.ts — ends every session of a staff user. */
  revokeAllUserSessions(userId: string): Promise<void>;
  /** gebeya/src/lib/disbursement-control.ts */
  getDisbursementControl: DisbursementSwitch['get'];
  areDisbursementsEnabled: DisbursementSwitch['isEnabled'];
  /** `prisma.auditLog` reads over both audit stores (see audit-log.facade.ts). */
  auditLog: AuditLogFacade;
  /** Development SMS bypass (ALLOW_SMS_BYPASS, never in production): no SMS is sent, codes go back to the screen. */
  isSmsBypassEnabled(): boolean;
}

function format(args: LogArgs): { message: string; err?: unknown } {
  const err = args.find((a) => a instanceof Error);
  const message = args
    .filter((a) => a !== err)
    .map((a) => (typeof a === 'string' ? a : safeStringify(a)))
    .join(' ');
  return { message, err };
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** Builds ScriptDeps for one script, logging under its name. */
@Injectable()
export class ScriptDepsFactory {
  private readonly env: ScriptEnv;
  private readonly auditLog: AuditLogFacade;

  constructor(
    private readonly db: PrismaService,
    private readonly audit: BusinessAudit,
    private readonly clock: BusinessClock,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    @Inject(BORROWER_ACCOUNTS) private readonly accounts: BorrowerAccounts,
    @Inject(BORROWER_CREDENTIALS) private readonly vault: BorrowerCredentialVault,
    @Inject(DISBURSEMENT_SWITCH) private readonly disbursements: DisbursementSwitch,
    @Inject(SESSION_TERMINATOR) private readonly sessions: SessionTerminator,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    const picked: Record<string, string> = {};
    for (const key of SCRIPT_ENV_KEYS) {
      const value = process.env[key];
      if (value !== undefined && value !== '') picked[key] = value;
    }
    // The browser-facing URL (NEXT_PUBLIC_APP_URL before) is PUBLIC_APP_URL now.
    picked.NEXT_PUBLIC_APP_URL = config.app.publicUrl;
    this.env = Object.freeze(picked);
    this.auditLog = new AuditLogFacade(this.db.client);
  }

  create(context: string): ScriptDeps {
    const log = new Logger(context);
    const write =
      (level: 'log' | 'warn' | 'error' | 'debug') =>
      (...args: LogArgs) => {
        const { message, err } = format(args);
        if (level === 'error') log.error(err ? { err } : {}, message);
        else log[level](err ? { err } : {}, message);
      };
    return {
      prisma: this.db.client,
      createAuditLog: (entry) => this.audit.log(entry),
      newAuditCorrelationId: () => randomUUID(),
      auditExternalApiRequest: (base, req) => this.audit.externalRequest(base, req),
      auditExternalApiResponse: (base, res) => this.audit.externalResponse(base, res),
      auditExternalApiError: (base, error, extra) => this.audit.externalError(base, error, extra),
      getAsOfDate: () => this.clock.asOfDate(),
      getServerAsOfDate: () => this.clock.asOfDate(),
      logger: {
        info: (m) => log.log(m),
        warn: (m) => log.warn(m),
        error: (m) => log.error(m),
        debug: (m) => log.debug(m),
      },
      console: {
        log: write('log'),
        info: write('log'),
        warn: write('warn'),
        error: write('error'),
        debug: write('debug'),
      },
      sendSms: (to, text, logMetadata) => this.sms.send(to, text, logMetadata),
      getPhoneNumbersForAccount: (phone) => this.accounts.phoneNumbersForAccount(phone),
      getActiveAccountNumber: (phone) => this.accounts.activeAccountNumber(phone),
      ...this.sessionApi(),
      env: this.env,
      auditLog: this.auditLog,
      revokeAllUserSessions: async (userId) => {
        await this.sessions.terminateAllForUser(userId, 'ACCESS_CHANGED');
      },
      getDisbursementControl: () => this.disbursements.get(),
      areDisbursementsEnabled: () => this.disbursements.isEnabled(),
      isSmsBypassEnabled: () => this.config.gebeya.smsBypass,
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          signal: init?.signal ?? AbortSignal.timeout(SCRIPT_FETCH_TIMEOUT_MS),
        }),
    };
  }

  /** Session helpers answered from the request principal (see script-session.ts). */
  private sessionApi(): ScriptSessionApi {
    const principal = () => RequestContext.get()?.principal;
    const isBorrower = (roles: readonly string[]) => roles.includes(BORROWER_ROLE);
    const bypassEnabled = () => this.config.gebeya.miniAppBypass.enabled;
    return {
      getSession: async () => {
        const p = principal();
        if (!p) return null;
        if (!isBorrower(p.roles)) return { userId: p.userId, sessionId: p.sessionId };
        const ctx = toBorrowerContext(p);
        const token = ctx.bypass ? 'dev-bypass' : await this.vault.find(p.sessionId);
        return {
          userId: ctx.sessionUserId ?? ctx.borrowerId,
          sessionId: p.sessionId,
          ...(token ? { superAppToken: token } : {}),
        };
      },
      getUserFromSession: async () => {
        const p = principal();
        if (!p || isBorrower(p.roles)) return null;
        const user = await this.db.client.user.findUnique({
          where: { id: p.userId },
          include: { role: true, loanProvider: true },
        });
        if (!user || user.status === 'Inactive' || user.deletedAt) return null;
        const {
          password: _password,
          mfaSecret: _mfaSecret,
          role,
          loanProvider,
          ...userWithoutSecrets
        } = user;
        const scriptUser: ScriptUser = {
          ...userWithoutSecrets,
          role: role.name,
          providerName: loanProvider?.name,
          permissions: parseRolePermissions(role.name, role.permissions),
          passwordChangeRequired: user.passwordChangeRequired,
        };
        return scriptUser;
      },
      requireMiniAppAuthContext: async (): Promise<MiniAppAuthContext> => {
        const p = principal();
        if (!p || !isBorrower(p.roles)) throw new MiniAppAuthError(401, 'Not authenticated');
        const ctx = toBorrowerContext(p);
        const token = ctx.bypass ? 'dev-bypass' : await this.vault.find(p.sessionId);
        if (!token) throw new MiniAppAuthError(401, 'Not authenticated');
        return {
          superAppToken: token,
          borrowerId: ctx.borrowerId,
          sessionUserId: ctx.sessionUserId,
        };
      },
      assertBorrowerMatches: (requestedBorrowerId, ctx) => {
        // Skip validation when running with dev bypass
        if (bypassEnabled()) return;
        if (!requestedBorrowerId) throw new MiniAppAuthError(400, 'borrowerId is required');
        if (String(requestedBorrowerId) !== String(ctx.borrowerId)) {
          throw new MiniAppAuthError(403, 'Forbidden');
        }
      },
      isMiniAppBypassEnabled: bypassEnabled,
    };
  }
}
