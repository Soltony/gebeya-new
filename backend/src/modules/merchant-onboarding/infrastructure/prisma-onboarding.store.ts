import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  Prisma,
  type MerchantApplication,
  type MerchantRegistrationPolicyVersion,
} from '#generated/prisma/client.js';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import { conflict } from '#modules/gebeya-core/application/gebeya-error.js';
import type { Evaluation } from '../application/engine.js';
import type {
  ApplicationChanges,
  ApplicationFilter,
  ApplicationRecord,
  ApplicationStore,
  EventRecord,
  FileRecord,
  NewEvent,
  PendingPolicyChange,
  PolicyStore,
  PolicyVersion,
  PolicyVersionSummary,
} from '../application/onboarding.ports.js';
import { policySchema, type Localized } from '../application/policy.js';
import { POLICY_ENTITY } from '../application/registration-policy.service.js';
import {
  OPEN_STATUSES,
  referenceFrom,
  type ActorType,
  type ApplicationStatus,
  type ContentType,
  type EventType,
} from '../domain/application.js';

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

/** "Bole · Central District": branch names repeat across districts. */
export const branchLabel = (name: string, district: string | null | undefined) =>
  district ? `${name} · ${district}` : name;

// ── Policy versions ─────────────────────────────────────────────────────────

function toVersion(row: MerchantRegistrationPolicyVersion): PolicyVersion {
  return {
    version: row.version,
    // Parsed again so a version stored before a setting existed gets its default.
    config: policySchema.parse(JSON.parse(row.config)),
    note: row.note,
    publishedAt: row.publishedAt,
    publishedById: row.publishedById,
    approvedById: row.approvedById,
  };
}

@Injectable()
export class PrismaPolicyStore implements PolicyStore {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  async current(): Promise<PolicyVersion | null> {
    const row = await this.db.merchantRegistrationPolicyVersion.findFirst({
      orderBy: { version: 'desc' },
    });
    return row ? toVersion(row) : null;
  }

  async find(version: number): Promise<PolicyVersion | null> {
    const row = await this.db.merchantRegistrationPolicyVersion.findUnique({ where: { version } });
    return row ? toVersion(row) : null;
  }

  async list(): Promise<PolicyVersionSummary[]> {
    const rows = await this.db.merchantRegistrationPolicyVersion.findMany({
      orderBy: { version: 'desc' },
      select: {
        version: true,
        note: true,
        publishedAt: true,
        publishedById: true,
        approvedById: true,
      },
    });
    const ids = [
      ...new Set(
        rows.flatMap((r) => [r.publishedById, r.approvedById]).filter((id): id is string => !!id),
      ),
    ];
    const users = ids.length
      ? await this.db.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, fullName: true },
        })
      : [];
    const name = (id: string | null) =>
      id ? (users.find((u) => u.id === id)?.fullName ?? null) : null;
    return rows.map((r) => ({
      ...r,
      publishedByName: name(r.publishedById),
      approvedByName: name(r.approvedById),
    }));
  }

  async pendingChange(): Promise<PendingPolicyChange | null> {
    const change = await this.db.pendingChange.findFirst({
      where: { entityType: POLICY_ENTITY, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        createdAt: true,
        createdById: true,
        payload: true,
        createdBy: { select: { fullName: true } },
      },
    });
    if (!change) return null;
    const payload = parseJson<{ updated?: { note?: string | null } }>(change.payload, {});
    return {
      id: change.id,
      createdAt: change.createdAt,
      createdById: change.createdById,
      makerName: change.createdBy.fullName,
      note: payload.updated?.note ?? null,
    };
  }

  async publish(input: {
    config: PolicyVersion['config'];
    note: string | null;
    publishedById: string;
    approvedById: string;
  }): Promise<PolicyVersion> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const latest = await this.db.merchantRegistrationPolicyVersion.findFirst({
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      try {
        const row = await this.db.merchantRegistrationPolicyVersion.create({
          data: {
            version: (latest?.version ?? 0) + 1,
            config: JSON.stringify(input.config),
            note: input.note,
            publishedById: input.publishedById,
            approvedById: input.approvedById,
          },
        });
        return toVersion(row);
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }
    }
    throw conflict('Another version was published at the same moment. Try again.');
  }
}

// ── Applications ────────────────────────────────────────────────────────────

function toRecord(row: MerchantApplication): ApplicationRecord {
  return {
    id: row.id,
    reference: row.reference,
    phone: row.phone,
    status: row.status as ApplicationStatus,
    businessName: row.businessName,
    contactName: row.contactName,
    email: row.email,
    branchId: row.branchId,
    answers: parseJson(row.answers, {}),
    policyVersion: row.policyVersion,
    evaluation: parseJson<Evaluation | null>(row.evaluation, null),
    outcome: row.outcome,
    score: row.score,
    applicantMessage: row.applicantMessage,
    declineReasons: parseJson<Localized[]>(row.declineReasons, []),
    requestedFields: parseJson<string[]>(row.requestedFields, []),
    pendingChangeId: row.pendingChangeId,
    merchantId: row.merchantId,
    userId: row.userId,
    submittedAt: row.submittedAt,
    decidedAt: row.decidedAt,
    decidedById: row.decidedById,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** The changes in their column form (JSON as text). */
function toData(changes: ApplicationChanges): Prisma.MerchantApplicationUncheckedUpdateManyInput {
  const { answers, evaluation, declineReasons, requestedFields, ...plain } = changes;
  return {
    ...plain,
    ...(answers !== undefined && { answers: JSON.stringify(answers) }),
    ...(evaluation !== undefined && {
      evaluation: evaluation === null ? null : JSON.stringify(evaluation),
    }),
    ...(declineReasons !== undefined && {
      declineReasons: declineReasons.length ? JSON.stringify(declineReasons) : null,
    }),
    ...(requestedFields !== undefined && {
      requestedFields: requestedFields.length ? JSON.stringify(requestedFields) : null,
    }),
  };
}

const fileSelect = {
  id: true,
  fieldKey: true,
  fileName: true,
  contentType: true,
  size: true,
  createdAt: true,
} as const;

const toFile = (
  row: Prisma.MerchantApplicationFileGetPayload<{ select: typeof fileSelect }>,
): FileRecord => ({
  ...row,
  contentType: row.contentType as ContentType,
});

/** Lists leave out the answers and the evaluation (the detail page has them). */
const listSelect = {
  id: true,
  reference: true,
  phone: true,
  status: true,
  businessName: true,
  contactName: true,
  email: true,
  branchId: true,
  policyVersion: true,
  outcome: true,
  score: true,
  applicantMessage: true,
  declineReasons: true,
  requestedFields: true,
  pendingChangeId: true,
  merchantId: true,
  userId: true,
  submittedAt: true,
  decidedAt: true,
  decidedById: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class PrismaApplicationStore implements ApplicationStore {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.db;
  }

  async create(phone: string): Promise<ApplicationRecord> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const row = await this.db.merchantApplication.create({
          data: { phone, reference: referenceFrom(randomBytes(6)), status: 'DRAFT' },
        });
        return toRecord(row);
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // One open application per phone (a filtered unique index): a request
        // at the same moment started it, so that one is used.
        const open = await this.db.merchantApplication.findFirst({
          where: { phone, status: { in: [...OPEN_STATUSES] } },
        });
        if (open) return toRecord(open);
        // Otherwise the reference was taken: try another.
      }
    }
    throw conflict('Could not start an application. Try again.');
  }

  async find(id: string): Promise<ApplicationRecord | null> {
    const row = await this.db.merchantApplication.findUnique({ where: { id } });
    return row ? toRecord(row) : null;
  }

  async latestForPhone(phone: string): Promise<ApplicationRecord | null> {
    const row = await this.db.merchantApplication.findFirst({
      where: { phone },
      orderBy: { createdAt: 'desc' },
    });
    return row ? toRecord(row) : null;
  }

  async lastDeclinedForPhone(phone: string): Promise<ApplicationRecord | null> {
    const row = await this.db.merchantApplication.findFirst({
      where: { phone, status: 'DECLINED' },
      orderBy: { decidedAt: 'desc' },
    });
    return row ? toRecord(row) : null;
  }

  countDeclinedForPhone(phone: string, exceptId: string): Promise<number> {
    return this.db.merchantApplication.count({
      where: { phone, status: 'DECLINED', id: { not: exceptId } },
    });
  }

  async update(
    id: string,
    changes: ApplicationChanges,
    from: readonly ApplicationStatus[] | null,
  ): Promise<ApplicationRecord | null> {
    const result = await this.db.merchantApplication.updateMany({
      where: { id, ...(from && { status: { in: [...from] } }) },
      data: toData(changes),
    });
    return result.count === 1 ? this.find(id) : null;
  }

  async list(filter: ApplicationFilter): Promise<{ items: ApplicationRecord[]; total: number }> {
    const search = filter.search;
    const where: Prisma.MerchantApplicationWhereInput = {
      ...(filter.statuses && { status: { in: [...filter.statuses] } }),
      ...(filter.outcome ? { outcome: filter.outcome } : {}),
      ...(filter.branchId ? { branchId: filter.branchId } : {}),
      ...(search
        ? {
            OR: [
              { reference: { contains: search } },
              { businessName: { contains: search } },
              { contactName: { contains: search } },
              { email: { contains: search } },
              { phone: { contains: search.replace(/^\+?(251|0)/, '') } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.merchantApplication.findMany({
        where,
        select: listSelect,
        orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
        skip: filter.skip,
        take: filter.take,
      }),
      this.db.merchantApplication.count({ where }),
    ]);
    return {
      items: rows.map((row) => toRecord({ ...row, answers: '{}', evaluation: null })),
      total,
    };
  }

  async countByStatus(
    branchId: string | null,
  ): Promise<Partial<Record<ApplicationStatus, number>>> {
    const groups = await this.db.merchantApplication.groupBy({
      by: ['status'],
      where: branchId ? { branchId } : {},
      _count: { _all: true },
    });
    return Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
  }

  async branchNames(ids: readonly string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const branches = await this.db.branch.findMany({
      where: { id: { in: unique } },
      select: { id: true, name: true, district: { select: { name: true } } },
    });
    return new Map(branches.map((b) => [b.id, branchLabel(b.name, b.district.name)]));
  }

  merchant(id: string) {
    return this.db.merchant.findUnique({
      where: { id },
      select: { id: true, name: true, status: true },
    });
  }

  async files(applicationId: string): Promise<FileRecord[]> {
    const rows = await this.db.merchantApplicationFile.findMany({
      where: { applicationId },
      select: fileSelect,
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toFile);
  }

  async addFile(
    applicationId: string,
    file: { fieldKey: string; fileName: string; contentType: ContentType; content: Buffer },
  ): Promise<FileRecord> {
    const row = await this.db.merchantApplicationFile.create({
      data: {
        applicationId,
        fieldKey: file.fieldKey,
        fileName: file.fileName,
        contentType: file.contentType,
        size: file.content.length,
        content: new Uint8Array(file.content),
      },
      select: fileSelect,
    });
    return toFile(row);
  }

  async fileContent(applicationId: string, fileId: string) {
    const row = await this.db.merchantApplicationFile.findFirst({
      where: { id: fileId, applicationId },
      select: { ...fileSelect, content: true },
    });
    if (!row) return null;
    const { content, ...file } = row;
    return { file: toFile(file), content: Buffer.from(content) };
  }

  async deleteFile(applicationId: string, fileId: string): Promise<boolean> {
    const result = await this.db.merchantApplicationFile.deleteMany({
      where: { id: fileId, applicationId },
    });
    return result.count > 0;
  }

  async deleteFilesExcept(applicationId: string, keepIds: readonly string[]): Promise<number> {
    const result = await this.db.merchantApplicationFile.deleteMany({
      where: { applicationId, ...(keepIds.length ? { id: { notIn: [...keepIds] } } : {}) },
    });
    return result.count;
  }

  async addEvent(applicationId: string, event: NewEvent): Promise<void> {
    await this.db.merchantApplicationEvent.create({
      data: {
        applicationId,
        type: event.type,
        actorType: event.actorType,
        actorId: event.actorId,
        actorName: event.actorName?.slice(0, 200) ?? null,
        message: event.message?.slice(0, 2000) ?? null,
        details: event.details ? JSON.stringify(event.details) : null,
      },
    });
  }

  async events(applicationId: string): Promise<EventRecord[]> {
    const rows = await this.db.merchantApplicationEvent.findMany({
      where: { applicationId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      type: row.type as EventType,
      actorType: row.actorType as ActorType,
      actorId: row.actorId,
      actorName: row.actorName,
      message: row.message,
      details: parseJson<Record<string, unknown> | null>(row.details, null),
      createdAt: row.createdAt,
    }));
  }
}
