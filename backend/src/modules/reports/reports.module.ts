import { Module } from '@nestjs/common';
import { ADMIN_OVERVIEW, REPORT_HANDLERS } from './application/report-handlers.port.js';
import {
  ScriptAdminOverview,
  ScriptReportHandlers,
} from './infrastructure/script-report.handlers.js';
import { AdminOverviewController, ReportsController } from './presentation/reports.controller.js';

/** Reports (loans, collections, income, transactions, National Bank, ...) and the admin dashboard. */
@Module({
  controllers: [ReportsController, AdminOverviewController],
  providers: [
    { provide: REPORT_HANDLERS, useClass: ScriptReportHandlers },
    { provide: ADMIN_OVERVIEW, useClass: ScriptAdminOverview },
  ],
})
export class ReportsModule {}
