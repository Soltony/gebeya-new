import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_LOGGER, type AuditLogger } from '#core/application/ports/audit-logger.port.js';
import type { AuditCategory, AuditOutcome } from '#core/domain/audit-record.js';
import { sanitizeForAudit, sanitizeHeaders, sanitizeUrl } from './audit-sanitize.js';

/**
 * A Gebeya business audit event, in the shape the original application wrote
 * them (`createAuditLog`): actor, action, the entity it concerns and free-form
 * details.
 */
export interface BusinessAuditEntry {
  actorId: string;
  action: string;
  entity?: string | null;
  entityId?: string | null;
  details?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/** A stored audit event, from either the hash-chained trail or the legacy table. */
export interface BusinessAuditRecord {
  id: string;
  actorId: string | null;
  action: string;
  entity: string | null;
  entityId: string | null;
  details: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  /** `chain` = audit_logs (this backend), `legacy` = AuditLog (original application). */
  source: 'chain' | 'legacy';
}

export interface BusinessAuditQuery {
  action?: string | readonly string[];
  entity?: string;
  entityId?: string | readonly string[];
  /** Matches details JSON containing this text (legacy rows store details as text). */
  detailsContains?: string;
  take?: number;
}

/**
 * Reads audit events from BOTH stores: the AppCore chain (`audit_logs`) and the
 * original application's `AuditLog` table. Gebeya uses some events as state
 * (e.g. "DISBURSEMENT_REVERSED" marks a reversal as done), so both histories
 * must be visible.
 */
export interface BusinessAuditReader {
  find(query: BusinessAuditQuery): Promise<BusinessAuditRecord[]>;
  exists(query: BusinessAuditQuery): Promise<boolean>;
}
export const BUSINESS_AUDIT_READER = Symbol('BusinessAuditReader');

/** Gebeya action names → AppCore audit category. */
export function categoryOf(action: string): AuditCategory {
  const a = action.toUpperCase();
  if (/LOGIN|LOGOUT|SESSION|TOKEN_VALIDATION|CONNECT/.test(a)) return 'AUTHENTICATION';
  if (/PASSWORD|SECURITY|UNAUTHORI[SZ]ED|FORBIDDEN|SIGNATURE|TAMPER/.test(a)) return 'SECURITY';
  if (
    /PAYMENT|REPAYMENT|PAYOUT|DISBURSE|REVERS|LOAN|LEDGER|JOURNAL|TAX|PENALTY|INTEREST|FEE|NPL|REFUND|DISTRIBUTION|FINANCING/.test(
      a,
    )
  ) {
    return 'FINANCIAL';
  }
  if (/EXTERNAL_API/.test(a)) return 'SYSTEM';
  return 'DATA_CHANGE';
}

/** Failure-like action names are recorded with outcome FAILURE (or DENIED when blocked). */
export function outcomeOf(action: string): AuditOutcome {
  const a = action.toUpperCase();
  if (/BLOCKED|DENIED/.test(a)) return 'DENIED';
  if (/FAIL|ERROR|INVALID/.test(a)) return 'FAILURE';
  return 'SUCCESS';
}

/** An event's details as the object stored in the audit metadata (JSON text is parsed). */
export function auditDetailsObject(details: unknown): Record<string, unknown> | null {
  if (details === undefined || details === null) return null;
  if (typeof details === 'string') {
    try {
      const parsed: unknown = JSON.parse(details);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : { value: parsed };
    } catch {
      return { value: details };
    }
  }
  if (typeof details === 'object' && !Array.isArray(details)) {
    return details as Record<string, unknown>;
  }
  return { value: details };
}

export interface ExternalApiAuditBase {
  actorId: string;
  ipAddress?: string;
  userAgent?: string;
  /** e.g. DISBURSEMENT, SMS, TOKEN_VALIDATION */
  integration: string;
  entity?: string;
  entityId?: string;
  correlationId?: string;
}

/**
 * Gebeya's audit API on top of AppCore's tamper-evident audit trail. Every
 * event is written to `audit_logs` (hash chained) through the AuditLogger port;
 * reads span the legacy table too (see BusinessAuditReader).
 */
@Injectable()
export class BusinessAudit {
  constructor(
    @Inject(AUDIT_LOGGER) private readonly audit: AuditLogger,
    @Inject(BUSINESS_AUDIT_READER) private readonly reader: BusinessAuditReader,
  ) {}

  /** Never throws (auditing must not break business flows). */
  async log(entry: BusinessAuditEntry): Promise<void> {
    await this.audit.record({
      action: entry.action,
      category: categoryOf(entry.action),
      outcome: outcomeOf(entry.action),
      errorCode: null,
      actorId: entry.actorId,
      actorUsername: null,
      resourceType: entry.entity ?? null,
      resourceId: entry.entityId ?? null,
      metadata: auditDetailsObject(entry.details),
      ...(entry.ipAddress && entry.ipAddress !== 'N/A' ? { ipAddress: entry.ipAddress } : {}),
      ...(entry.userAgent && entry.userAgent !== 'N/A' ? { userAgent: entry.userAgent } : {}),
    });
  }

  find(query: BusinessAuditQuery): Promise<BusinessAuditRecord[]> {
    return this.reader.find(query);
  }

  exists(query: BusinessAuditQuery): Promise<boolean> {
    return this.reader.exists(query);
  }

  // ── External API calls (gebeya/src/lib/audit-log.ts) ──────────────────────

  async externalRequest(
    base: ExternalApiAuditBase,
    req: { method: string; url: string; headers?: Record<string, string>; body?: unknown },
  ): Promise<string> {
    const correlationId = base.correlationId ?? randomUUID();
    await this.log({
      actorId: base.actorId,
      action: 'EXTERNAL_API_REQUEST_SENT',
      entity: base.entity ?? 'EXTERNAL_API',
      entityId: base.entityId,
      ipAddress: base.ipAddress,
      userAgent: base.userAgent,
      details: sanitizeForAudit({
        correlationId,
        integration: base.integration,
        request: {
          method: req.method,
          url: sanitizeUrl(req.url),
          headers: sanitizeHeaders(req.headers),
          body: sanitizeForAudit(req.body) as unknown,
        },
      }),
    });
    return correlationId;
  }

  async externalResponse(
    base: ExternalApiAuditBase,
    res: {
      status?: number;
      statusText?: string;
      headers?: Record<string, string>;
      body?: unknown;
      durationMs?: number;
    },
  ): Promise<string> {
    const correlationId = base.correlationId ?? randomUUID();
    await this.log({
      actorId: base.actorId,
      action: 'EXTERNAL_API_RESPONSE_RECEIVED',
      entity: base.entity ?? 'EXTERNAL_API',
      entityId: base.entityId,
      ipAddress: base.ipAddress,
      userAgent: base.userAgent,
      details: sanitizeForAudit({
        correlationId,
        integration: base.integration,
        response: {
          status: res.status,
          statusText: res.statusText,
          headers: sanitizeHeaders(res.headers),
          body: sanitizeForAudit(res.body) as unknown,
          durationMs: res.durationMs,
        },
      }),
    });
    return correlationId;
  }

  async externalError(
    base: ExternalApiAuditBase,
    error: unknown,
    extra?: {
      durationMs?: number;
      request?: { method?: string; url?: string; headers?: Record<string, string>; body?: unknown };
    },
  ): Promise<string> {
    const correlationId = base.correlationId ?? randomUUID();
    const message = error instanceof Error ? error.message : String(error);
    await this.log({
      actorId: base.actorId,
      action: 'EXTERNAL_API_ERROR',
      entity: base.entity ?? 'EXTERNAL_API',
      entityId: base.entityId,
      ipAddress: base.ipAddress,
      userAgent: base.userAgent,
      details: sanitizeForAudit({
        correlationId,
        integration: base.integration,
        error: { message, name: error instanceof Error ? error.name : undefined },
        durationMs: extra?.durationMs,
        request: extra?.request
          ? {
              method: extra.request.method,
              url: extra.request.url ? sanitizeUrl(extra.request.url) : undefined,
              headers: extra.request.headers ? sanitizeHeaders(extra.request.headers) : undefined,
              body: extra.request.body
                ? (sanitizeForAudit(extra.request.body) as unknown)
                : undefined,
            }
          : undefined,
      }),
    });
    return correlationId;
  }
}
