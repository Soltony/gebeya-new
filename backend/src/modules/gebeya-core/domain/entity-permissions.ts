/**
 * Which permission modules cover an entity type (moved unchanged from
 * gebeya/src/lib/permissions.ts). Used where the original application checked
 * `hasPermissionForEntity(user, 'StockLocation', 'read')`: holding the action on
 * ANY of the listed modules is enough.
 */

/** Top-level admin menu modules (kebab-cased labels), as the original menu defines them. */
export const MENU_MODULE_KEYS = [
  'merchant-dashboard',
  'dashboard',
  'reports',
  'approvals',
  'reversals',
  'reversal-approval',
  'pending-payments',
  'payment-approvals',
  'manual-repayment',
  'repayment-approvals',
  'npl',
  'npl-collection',
  'sms-management',
  'branch',
  'districts',
  'merchants',
  'merchants-approvals',
  'merchant-applications',
  'merchant-registration',
  'discount-settlements',
  'merchant-payouts',
  'affiliates',
  'points',
  'access-control',
  'scoring-engine',
  'tax',
  'settings',
  'disbursement-control',
  'audit-logs',
] as const;

const MODULE_KEYS: readonly string[] = MENU_MODULE_KEYS;

const ENTITY_TO_MODULE: Record<string, string[]> = {
  loanprovider: ['settings', 'providers'],
  loanproduct: ['settings', 'products'],
  tax: ['tax', 'settings'],
  approval: ['approvals'],
  approvals: ['approvals'],
  pendingchange: ['approvals'],
  disbursementreversal: ['approvals', 'reversal-approval'],
  disbursementcancel: ['approvals', 'reversal-approval'],
  loanreversal: ['reversals', 'reversal-approval'],
  loancancel: ['reversals', 'reversal-approval'],
  pendingpaymentresolve: ['pending-payments', 'payment-approvals', 'approvals'],
  eligibilitylist: ['settings'],
  dataprovisioningupload: ['settings', 'scoring-engine'],
  termsandconditions: ['settings'],
  deliveryagreementtemplate: ['settings'],
  loancycleconfig: ['settings'],
  dataprovisioningconfig: ['scoring-engine', 'settings'],
  scoringrules: ['scoring-engine'],
  statementparameter: ['scoring-engine'],
  smstemplate: ['sms-management'],
  smscampaign: ['sms-management'],
  smslog: ['sms-management'],
  merchant: ['merchants', 'branch'],
  merchants: ['merchants'],
  productcategory: ['branch'],
  item: ['merchants'],
  itemvariant: ['merchants'],
  discountrule: ['merchants'],
  order: ['orders', 'merchants'],
  stocklocation: ['branch', 'merchants'],
  inventorylevel: ['merchants', 'branch'],
  district: ['branch'],
  branch: ['branch'],
  affiliateprogram: ['affiliates'],
  affiliate: ['affiliates'],
  affiliatepayoutbatch: ['affiliates'],
  affiliatepointssettings: ['affiliates'],
  affiliatepointadjustment: ['affiliates'],
  affiliateaccount: ['affiliates'],
  affiliateaccountmovement: ['affiliates'],
  referralruleset: ['affiliates'],
  pointsconfiguration: ['points'],
  pointsadjustment: ['points'],
  merchantapplication: ['merchant-applications'],
  merchantregistrationpolicy: ['merchant-registration'],
  discountsettlement: ['discount-settlements'],
  merchantpayout: ['merchant-payouts'],
};

function pascalOrCamelToKebab(name: string): string {
  if (!name) return name;
  return name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

export function entityTypeToPermissionKeys(entityType: string): string[] {
  const kebab = pascalOrCamelToKebab(entityType || '');
  const flat = (entityType || '').toLowerCase();
  const keys = new Set<string>();

  ENTITY_TO_MODULE[flat]?.forEach((k) => keys.add(k));

  // Heuristics limited to known module keys
  if (flat.includes('product') && MODULE_KEYS.includes('settings')) keys.add('settings');
  if (flat.includes('provider') && MODULE_KEYS.includes('settings')) keys.add('settings');
  if (flat.includes('tax') && MODULE_KEYS.includes('tax')) keys.add('tax');
  if ((flat.includes('approval') || flat.includes('approvals')) && MODULE_KEYS.includes('approvals')) {
    keys.add('approvals');
  }

  // Only allow direct matches that are valid module keys
  if (MODULE_KEYS.includes(kebab)) keys.add(kebab);
  if (MODULE_KEYS.includes(flat)) keys.add(flat);

  return Array.from(keys);
}

/** `module:action` codes that grant `action` on the entity type (any one is enough). */
export function entityPermissionCodes(entityType: string, action: string): string[] {
  return entityTypeToPermissionKeys(entityType).map((module) => `${module}:${action}`);
}
