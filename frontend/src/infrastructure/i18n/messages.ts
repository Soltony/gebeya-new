/**
 * Message catalogue. Each feature owns its translations in
 * features/<feature>/i18n/<locale>.json under its own top-level namespace, so
 * teams edit their own files without conflicts. Register new features here.
 */
type Messages = Record<string, unknown>;

const catalogue: Record<string, Array<() => Promise<{ default: Messages }>>> = {
  en: [
    () => import('@/shared/i18n/en.json'),
    () => import('@/features/auth/i18n/en.json'),
    () => import('@/features/dashboard/i18n/en.json'),
    () => import('@/features/dashboards/i18n/en.json'),
    () => import('@/features/users/i18n/en.json'),
    () => import('@/features/roles/i18n/en.json'),
    () => import('@/features/audit/i18n/en.json'),
    () => import('@/features/profile/i18n/en.json'),
    () => import('@/features/approvals/i18n/en.json'),
    () => import('@/features/notifications/i18n/en.json'),
    () => import('@/features/reference-data/i18n/en.json'),
    () => import('@/features/compliance/i18n/en.json'),
    () => import('@/features/quick-search/i18n/en.json'),
    () => import('@/features/component-gallery/i18n/en.json'),
    () => import('@/features/settings/i18n/en.json'),
    () => import('@/features/documents/i18n/en.json'),
    () => import('@/features/gebeya-core/i18n/en.json'),
    () => import('@/features/scoring/i18n/en.json'),
    () => import('@/features/storefront/i18n/en.json'),
    () => import('@/features/merchant-onboarding/i18n/en.json'),
    () => import('@/features/borrower-portal/i18n/en.json'),
    () => import('@/features/telegram/i18n/en.json'),
    () => import('@/features/marketplace/i18n/en.json'),
    () => import('@/features/lending-config/i18n/en.json'),
    () => import('@/features/change-requests/i18n/en.json'),
    () => import('@/features/reports/i18n/en.json'),
    () => import('@/features/cbs-npl/i18n/en.json'),
    () => import('@/features/repayments/i18n/en.json'),
    () => import('@/features/reversals/i18n/en.json'),
    () => import('@/features/loans/i18n/en.json'),
    () => import('@/features/borrowers/i18n/en.json'),
    () => import('@/features/referral-points/i18n/en.json'),
    () => import('@/features/discount-settlements/i18n/en.json'),
    () => import('@/features/merchant-payouts/i18n/en.json'),
    () => import('@/features/sms/i18n/en.json'),
    () => import('@/features/organization/i18n/en.json'),
    // appcore:messages:en (feature generator inserts new catalogues above this line)
  ],
  am: [
    () => import('@/shared/i18n/am.json'),
    () => import('@/features/auth/i18n/am.json'),
    () => import('@/features/dashboard/i18n/am.json'),
    () => import('@/features/dashboards/i18n/am.json'),
    () => import('@/features/users/i18n/am.json'),
    () => import('@/features/roles/i18n/am.json'),
    () => import('@/features/audit/i18n/am.json'),
    () => import('@/features/profile/i18n/am.json'),
    () => import('@/features/approvals/i18n/am.json'),
    () => import('@/features/notifications/i18n/am.json'),
    () => import('@/features/reference-data/i18n/am.json'),
    () => import('@/features/compliance/i18n/am.json'),
    () => import('@/features/quick-search/i18n/am.json'),
    () => import('@/features/component-gallery/i18n/am.json'),
    () => import('@/features/settings/i18n/am.json'),
    () => import('@/features/documents/i18n/am.json'),
    () => import('@/features/gebeya-core/i18n/am.json'),
    () => import('@/features/scoring/i18n/am.json'),
    () => import('@/features/storefront/i18n/am.json'),
    () => import('@/features/merchant-onboarding/i18n/am.json'),
    () => import('@/features/borrower-portal/i18n/am.json'),
    () => import('@/features/telegram/i18n/am.json'),
    () => import('@/features/marketplace/i18n/am.json'),
    () => import('@/features/lending-config/i18n/am.json'),
    () => import('@/features/change-requests/i18n/am.json'),
    () => import('@/features/reports/i18n/am.json'),
    () => import('@/features/cbs-npl/i18n/am.json'),
    () => import('@/features/repayments/i18n/am.json'),
    () => import('@/features/reversals/i18n/am.json'),
    () => import('@/features/loans/i18n/am.json'),
    () => import('@/features/borrowers/i18n/am.json'),
    () => import('@/features/referral-points/i18n/am.json'),
    () => import('@/features/discount-settlements/i18n/am.json'),
    () => import('@/features/merchant-payouts/i18n/am.json'),
    () => import('@/features/sms/i18n/am.json'),
    () => import('@/features/organization/i18n/am.json'),
    // appcore:messages:am (feature generator inserts new catalogues above this line)
  ],
};

export async function loadMessages(locale: string): Promise<Messages> {
  const loaders = catalogue[locale] ?? catalogue.en!;
  const modules = await Promise.all(loaders.map((load) => load()));
  return Object.assign({}, ...modules.map((m) => m.default)) as Messages;
}
