import { Injectable } from '@nestjs/common';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import type { StaffDirectory, StaffMember } from '../application/staff-directory.port.js';

@Injectable()
export class PrismaStaffDirectory implements StaffDirectory {
  constructor(private readonly prisma: PrismaService) {}

  async find(id: string): Promise<StaffMember | null> {
    const user = await this.prisma.db.user.findUnique({
      where: { id },
      select: {
        id: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        loanProviderId: true,
        branchId: true,
        merchantId: true,
        role: { select: { name: true } },
      },
    });
    if (!user) return null;
    const { role, ...rest } = user;
    return { ...rest, roleName: role.name };
  }

  async displayName(id: string): Promise<string> {
    const user = await this.find(id);
    return user ? user.fullName || user.email : id;
  }

  async idByPhoneNumber(phoneNumber: string): Promise<string | null> {
    const user = await this.prisma.db.user.findUnique({
      where: { phoneNumber },
      select: { id: true },
    });
    return user?.id ?? null;
  }
}
