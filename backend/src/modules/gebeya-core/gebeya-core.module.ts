import { Global, Module } from '@nestjs/common';
import { BORROWER_ACCOUNTS } from './application/borrower-accounts.port.js';
import { BORROWER_CREDENTIALS } from './application/borrower-credentials.port.js';
import { BusinessAudit, BUSINESS_AUDIT_READER } from './application/business-audit.js';
import { BusinessClock } from './application/business-clock.js';
import { DISBURSEMENT_SWITCH } from './application/disbursement-switch.port.js';
import { SPREADSHEET_READER } from './application/spreadsheet.port.js';
import { STAFF_DIRECTORY } from './application/staff-directory.port.js';
import { PrismaStaffDirectory } from './infrastructure/prisma-staff-directory.js';
import { ExcelJsSpreadsheetReader } from './infrastructure/exceljs-spreadsheet.reader.js';
import { KeyValueBorrowerCredentialVault } from './infrastructure/kv-borrower-credentials.js';
import { LegacyAuditHistory } from './infrastructure/legacy-audit-history.js';
import { PrismaBorrowerAccounts } from './infrastructure/prisma-borrower-accounts.js';
import { PrismaBusinessAuditReader } from './infrastructure/prisma-business-audit.reader.js';
import { PrismaDisbursementSwitch } from './infrastructure/prisma-disbursement-switch.js';
import { ScriptDepsFactory } from './infrastructure/script-deps.js';

/**
 * Gebeya shared kernel: the business clock (as-of date), the business audit
 * facade (writes to the AppCore audit chain, reads both audit stores until the
 * original history is copied into it — LegacyAuditHistory), the
 * spreadsheet reader, borrower account links and credentials, the disbursement
 * kill switch and the business types every Gebeya module uses. Global, like CoreModule.
 */
@Global()
@Module({
  providers: [
    BusinessClock,
    BusinessAudit,
    { provide: BUSINESS_AUDIT_READER, useClass: PrismaBusinessAuditReader },
    LegacyAuditHistory,
    { provide: SPREADSHEET_READER, useClass: ExcelJsSpreadsheetReader },
    { provide: STAFF_DIRECTORY, useClass: PrismaStaffDirectory },
    { provide: BORROWER_ACCOUNTS, useClass: PrismaBorrowerAccounts },
    { provide: BORROWER_CREDENTIALS, useClass: KeyValueBorrowerCredentialVault },
    { provide: DISBURSEMENT_SWITCH, useClass: PrismaDisbursementSwitch },
    ScriptDepsFactory,
  ],
  exports: [
    BusinessClock,
    BusinessAudit,
    BUSINESS_AUDIT_READER,
    SPREADSHEET_READER,
    STAFF_DIRECTORY,
    BORROWER_ACCOUNTS,
    BORROWER_CREDENTIALS,
    DISBURSEMENT_SWITCH,
    ScriptDepsFactory,
    LegacyAuditHistory,
  ],
})
export class GebeyaCoreModule {}
