import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type { DisbursementSwitch } from '../application/disbursement-switch.port.js';

const GLOBAL_ID = 'global';

/** Single-row DisbursementControl table (raw SQL as in gebeya/src/lib/disbursement-control.ts). */
@Injectable()
export class PrismaDisbursementSwitch implements DisbursementSwitch {
  private readonly logger = new Logger('DisbursementControl');

  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<{ enabled: boolean; updatedAt: Date | null }> {
    const db = this.prisma.client;
    try {
      const rows = await db.$queryRaw<Array<{ enabled: boolean; updatedAt: Date }>>`
        SELECT TOP 1 [enabled] as enabled, [updatedAt] as updatedAt
        FROM [dbo].[DisbursementControl]
        WHERE [id] = ${GLOBAL_ID}
      `;
      const row = rows[0];
      if (row) return { enabled: !!row.enabled, updatedAt: row.updatedAt ?? null };

      // Initialize the row (id='global') when missing.
      await db.$executeRaw`
        INSERT INTO [dbo].[DisbursementControl] ([id], [enabled], [updatedAt])
        VALUES (${GLOBAL_ID}, 1, SYSUTCDATETIME())
      `;
      return { enabled: true, updatedAt: null };
    } catch (error) {
      // Fail open: if the flag cannot be read, disbursements stay allowed
      // (avoids accidental outages when the table is missing).
      this.logger.error({ err: error }, '[disbursement-control] failed to read control flag');
      return { enabled: true, updatedAt: null };
    }
  }

  async isEnabled(): Promise<boolean> {
    return (await this.get()).enabled;
  }

  async set(enabled: boolean, updatedById: string): Promise<{ enabled: boolean; updatedAt: Date | null }> {
    const db = this.prisma.client;
    // Ensure the row exists, then update (SQL Server safe pattern).
    await db.$executeRaw`
      IF NOT EXISTS (SELECT 1 FROM [dbo].[DisbursementControl] WHERE [id] = 'global')
      BEGIN
        INSERT INTO [dbo].[DisbursementControl] ([id], [enabled], [updatedAt])
        VALUES ('global', 1, SYSUTCDATETIME())
      END
    `;
    await db.$executeRaw`
      UPDATE [dbo].[DisbursementControl]
      SET [enabled] = ${enabled ? 1 : 0},
          [updatedById] = ${updatedById},
          [updatedAt] = SYSUTCDATETIME()
      WHERE [id] = 'global'
    `;
    return this.get();
  }
}
