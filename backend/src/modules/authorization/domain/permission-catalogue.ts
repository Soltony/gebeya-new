/**
 * The permission catalogue and the standard roles the product ships with.
 *
 * Single source of truth for:
 *   • `npm run db:seed`                      development / test databases
 *   • `npm run cli -- permissions:sync`      every environment, including production
 *   • `GET /permissions`                     the role editor's permission picker
 *
 * Codes follow `<resource>:<action>[:<scope>]` (see permission.ts).
 *
 * Gebeya modules are the screens of the admin portal. Their codes are the
 * `<module>.<action>` flags stored in `Role.permissions` (see
 * roles/domain/role-permissions.ts), so existing roles keep their meaning.
 */

/** Gebeya admin modules (kebab-case keys stored in Role.permissions) and what they cover. */
export const GEBEYA_MODULES: Record<string, string> = {
  'merchant-dashboard': 'Merchant dashboard',
  dashboard: 'Dashboard',
  reports: 'Reports',
  approvals: 'Approvals (provider, product, tax and settings changes)',
  reversals: 'Reversals',
  'reversal-approval': 'Reversal approval',
  'pending-payments': 'Pending payments',
  'payment-approvals': 'Payment approvals',
  'manual-repayment': 'Manual repayment',
  'repayment-approvals': 'Repayment approvals',
  npl: 'Non-performing loans',
  'npl-collection': 'NPL collection (CBS)',
  'sms-management': 'SMS management',
  branch: 'Branch',
  districts: 'Districts',
  merchants: 'Merchants',
  discounts: 'Bank discounts (merchants manage their own under Merchants)',
  'discount-settlements':
    'Bank discount settlements (View = reports; Create = prepare, Update = record payments, Delete = void; merchant users: view their own)',
  'merchant-payouts':
    'Merchant payouts for YagoutPay orders (View = reports; Create = prepare, Update = record transfers, Delete = void; merchant users: view their own)',
  'merchants-approvals': 'Merchants approvals',
  'merchant-applications':
    'Merchant applications (self-registration: Update = ask for information, decline, approve)',
  'merchant-registration':
    'Merchant registration form and criteria (Update = submit changes for approval)',
  affiliates: 'Affiliates (programs, affiliates, payouts, points, the Affiliate Program account)',
  points:
    'Points & Rewards (View = wallets, ledger and liability; Update = submit exchange-rate, redemption-policy and manual-adjustment changes for approval)',
  'access-control': 'Users and roles (Administration › Users, Roles & permissions)',
  'scoring-engine': 'Scoring engine',
  tax: 'Tax',
  settings: 'Settings (providers, products, terms)',
  'disbursement-control': 'Disbursement control',
  'audit-logs': 'Audit trail (Governance › Audit; details for Auditor and Super Admin only)',
  providers: 'Loan providers',
  products: 'Loan products',
};

/** The four flags the access-control screen stores for every module. */
export const GEBEYA_ACTIONS = ['create', 'read', 'update', 'delete'] as const;

const ACTION_LABELS: Record<(typeof GEBEYA_ACTIONS)[number], string> = {
  create: 'Create',
  read: 'View',
  update: 'Update',
  delete: 'Delete',
};

/** Framework capabilities that have no Gebeya module. */
const FRAMEWORK_PERMISSIONS: Record<string, string> = {
  '*': 'Super user — every permission',
  'approvals:approve': 'Decide maker–checker requests of the framework approval workflow',
  'notifications:broadcast': 'Send announcements to users',
  'reference-data:read': 'View reference data lists',
  'reference-data:manage': 'Create and change reference data',
  'compliance:read': 'View security policies, audit integrity and retention',
  'compliance:manage': 'Run data retention and audit anchoring',
  'system-settings:read': 'View runtime settings (company, formats, mail, documents)',
  'system-settings:manage': 'Change runtime settings',
  'documents:send': 'E-mail a record as a PDF document',
};

function moduleCatalogue(): Record<string, string> {
  const entries: Array<[string, string]> = [];
  for (const [module, label] of Object.entries(GEBEYA_MODULES)) {
    for (const action of GEBEYA_ACTIONS) {
      entries.push([`${module}:${action}`, `${label} — ${ACTION_LABELS[action]}`]);
    }
  }
  return Object.fromEntries(entries);
}

export const PERMISSION_CATALOGUE: Record<string, string> = {
  ...FRAMEWORK_PERMISSIONS,
  ...moduleCatalogue(),
  // Manual repayment: checkers may hold an explicit approve flag (stored next to CRUD).
  'manual-repayment:approve': 'Manual repayment — Approve',
  'repayment-approvals:approve': 'Repayment approvals — Approve',
  // Bank discount settlements: the checker approves for payment (never their own).
  'discount-settlements:approve': 'Bank discount settlements — Approve',
  // Merchant payouts: the checker approves for transfer (never their own).
  'merchant-payouts:approve': 'Merchant payouts — Approve',
  // appcore:permissions (feature generator inserts new permissions above this line)
};

export interface SystemRoleDefinition {
  name: string;
  description: string;
  permissions: string[];
}

/**
 * Roles created as system roles (`isSystem`): they cannot be renamed or deleted.
 * Keys are role codes; names are the role names stored in the Gebeya `Role` table.
 */
/** Role every borrower session carries (super-app or Telegram customer, never staff). */
export const BORROWER_ROLE = 'BORROWER';

/** Role of web shop sessions (phone verified by a one-time code): the web shop only. */
export const SHOPPER_ROLE = 'SHOPPER';

export const SYSTEM_ROLES: Record<string, SystemRoleDefinition> = {
  SUPER_ADMIN: {
    name: 'Super Admin',
    description: 'Unrestricted access',
    permissions: ['*'],
  },
};
