import { Injectable } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type { ChangeRequestFiles } from '../application/change-request.ports.js';

/** Change request files in the ChangeRequestFile table (VARBINARY, not base64 text). */
@Injectable()
export class PrismaChangeRequestFiles implements ChangeRequestFiles {
  constructor(private readonly prisma: PrismaService) {}

  async save(file: { fileName: string; content: Buffer; createdById: string }): Promise<string> {
    const saved = await this.prisma.db.changeRequestFile.create({
      data: {
        fileName: file.fileName.slice(0, 260),
        size: file.content.length,
        content: new Uint8Array(file.content),
        createdById: file.createdById,
      },
      select: { id: true },
    });
    return saved.id;
  }

  async content(id: string): Promise<Buffer | null> {
    const file = await this.prisma.db.changeRequestFile.findUnique({
      where: { id },
      select: { content: true },
    });
    return file ? Buffer.from(file.content) : null;
  }
}
