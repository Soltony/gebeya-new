import { Module } from '@nestjs/common';
import { ACCESS_CONTROL_HANDLERS, CURRENT_STAFF_USER } from './application/access-control.ports.js';
import {
  PrismaCurrentStaffUser,
  ScriptAccessControlHandlers,
} from './infrastructure/script-access-control.handlers.js';
import { AccessControlController } from './presentation/access-control.controller.js';

/**
 * Gebeya access control: staff accounts, roles with module flags, branch
 * staff. Sign-in, sessions, MFA and password changes are AppCore's (auth module).
 */
@Module({
  controllers: [AccessControlController],
  providers: [
    { provide: ACCESS_CONTROL_HANDLERS, useClass: ScriptAccessControlHandlers },
    { provide: CURRENT_STAFF_USER, useClass: PrismaCurrentStaffUser },
  ],
})
export class AccessControlModule {}
