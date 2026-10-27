import { Module } from '@nestjs/common';
import { ACCESS_CONTROL_HANDLERS, CURRENT_STAFF_USER } from './application/access-control.ports.js';
import { ProviderScopePolicies } from './application/provider-scope.policies.js';
import {
  PrismaCurrentStaffUser,
  ScriptAccessControlHandlers,
} from './infrastructure/script-access-control.handlers.js';
import {
  BranchOptionSource,
  LoanProviderOptionSource,
  MerchantOptionSource,
} from './infrastructure/staff-affiliation.option-sources.js';
import { AccessControlController } from './presentation/access-control.controller.js';

/**
 * Gebeya access control: the staff-account API the Branch and Districts pages
 * use (merchant and branch staff) and the loan-provider scopes of AppCore's
 * user administration, which replaced the Access Control screen. Sign-in,
 * sessions, MFA and password changes are AppCore's (auth module).
 */
@Module({
  controllers: [AccessControlController],
  providers: [
    { provide: ACCESS_CONTROL_HANDLERS, useClass: ScriptAccessControlHandlers },
    { provide: CURRENT_STAFF_USER, useClass: PrismaCurrentStaffUser },
    ProviderScopePolicies,
    LoanProviderOptionSource,
    MerchantOptionSource,
    BranchOptionSource,
  ],
})
export class AccessControlModule {}
