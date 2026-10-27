import { Injectable } from '@nestjs/common';
import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { BorrowerHandlers } from '../application/borrower-handlers.port.js';
import { borrowerAgreementsRoute } from './scripts/borrower-agreements.route.js';
import { borrowerExportRoute } from './scripts/borrower-export.route.js';
import { fetchCustomerRoute } from './scripts/fetch-customer.route.js';
import { fetchStatementRoute } from './scripts/fetch-statement.route.js';
import { loanAccountsRoute } from './scripts/loan-accounts.route.js';
import { nplBorrowersRoute } from './scripts/npl-borrowers.route.js';
import { phoneAccountsRoute } from './scripts/phone-accounts.route.js';

/** The moved borrower route handlers, bound to this backend. */
@Injectable()
export class ScriptBorrowerHandlers implements BorrowerHandlers {
  readonly loanAccounts: RouteHandler;
  readonly listPhoneAccounts: RouteHandler;
  readonly linkPhoneAccount: RouteHandler;
  readonly activatePhoneAccount: RouteHandler;
  readonly fetchCustomer: RouteHandler;
  readonly fetchStatement: RouteHandler;
  readonly agreementStatus: RouteHandler;
  readonly acceptAgreement: RouteHandler;
  readonly nplBorrowers: RouteHandler;
  readonly sampleExport: RouteHandler;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('Borrowers');
    this.loanAccounts = loanAccountsRoute(deps).POST;
    const phoneAccounts = phoneAccountsRoute(deps);
    this.listPhoneAccounts = phoneAccounts.GET;
    this.linkPhoneAccount = phoneAccounts.POST;
    this.activatePhoneAccount = phoneAccounts.PATCH;
    this.fetchCustomer = fetchCustomerRoute(deps).POST;
    this.fetchStatement = fetchStatementRoute(deps).POST;
    const agreements = borrowerAgreementsRoute(deps);
    this.agreementStatus = agreements.GET;
    this.acceptAgreement = agreements.POST;
    this.nplBorrowers = nplBorrowersRoute(deps).GET;
    this.sampleExport = borrowerExportRoute(deps).GET;
  }
}
