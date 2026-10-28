import { Injectable } from '@nestjs/common';
import type { RouteHandler } from '#modules/gebeya-core/application/handler-response.js';
import { ScriptDepsFactory } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { BorrowerHandlers } from '../application/borrower-handlers.port.js';
import { borrowerAgreementsRoute } from './scripts/borrower-agreements.route.js';
import { borrowerExportRoute } from './scripts/borrower-export.route.js';
import { dataFetchRoute } from './scripts/data-fetch.route.js';
import { dataStatusRoute } from './scripts/data-status.route.js';
import { fetchCustomerRoute } from './scripts/fetch-customer.route.js';
import { fetchStatementRoute } from './scripts/fetch-statement.route.js';
import { loanAccountsRoute } from './scripts/loan-accounts.route.js';
import { nplBorrowersRoute } from './scripts/npl-borrowers.route.js';
import { phoneAccountsRoute } from './scripts/phone-accounts.route.js';
import { statementFiguresRoute } from './scripts/statement-figures.route.js';
import { statementParametersRoute } from './scripts/statement-parameters.route.js';

/** The moved borrower route handlers, bound to this backend. */
@Injectable()
export class ScriptBorrowerHandlers implements BorrowerHandlers {
  readonly loanAccounts: RouteHandler;
  readonly listPhoneAccounts: RouteHandler;
  readonly linkPhoneAccount: RouteHandler;
  readonly activatePhoneAccount: RouteHandler;
  readonly fetchCustomer: RouteHandler;
  readonly fetchStatement: RouteHandler;
  readonly dataStatus: RouteHandler;
  readonly agreementStatus: RouteHandler;
  readonly acceptAgreement: RouteHandler;
  readonly nplBorrowers: RouteHandler;
  readonly sampleExport: RouteHandler;
  readonly dataFetchSettings: RouteHandler;
  readonly saveDataFetchSettings: RouteHandler;
  readonly statementFigures: RouteHandler;
  readonly statementParameters: RouteHandler;
  readonly previewStatementParameter: RouteHandler;

  constructor(scripts: ScriptDepsFactory) {
    const deps = scripts.create('Borrowers');
    this.loanAccounts = loanAccountsRoute(deps).POST;
    const phoneAccounts = phoneAccountsRoute(deps);
    this.listPhoneAccounts = phoneAccounts.GET;
    this.linkPhoneAccount = phoneAccounts.POST;
    this.activatePhoneAccount = phoneAccounts.PATCH;
    this.fetchCustomer = fetchCustomerRoute(deps).POST;
    this.fetchStatement = fetchStatementRoute(deps).POST;
    this.dataStatus = dataStatusRoute(deps).GET;
    const agreements = borrowerAgreementsRoute(deps);
    this.agreementStatus = agreements.GET;
    this.acceptAgreement = agreements.POST;
    this.nplBorrowers = nplBorrowersRoute(deps).GET;
    this.sampleExport = borrowerExportRoute(deps).GET;
    const dataFetch = dataFetchRoute(deps);
    this.dataFetchSettings = dataFetch.GET;
    this.saveDataFetchSettings = dataFetch.PUT;
    this.statementFigures = statementFiguresRoute(deps).GET;
    const statementParameters = statementParametersRoute(deps);
    this.statementParameters = statementParameters.GET;
    this.previewStatementParameter = statementParameters.PREVIEW;
  }
}
