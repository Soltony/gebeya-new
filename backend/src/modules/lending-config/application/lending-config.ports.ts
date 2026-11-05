/** Lending configuration persistence (providers, products, terms, agreements, tax). */
export interface LendingConfigStore {
  /** Providers with products; 'ALL' for unscoped callers, null for none. */
  providersWithProducts(scopeProviderId: string | null): Promise<unknown[]>;
  /** The settings screen's providers (one provider when scoped) and tax config. */
  settingsData(scopeProviderId: string | undefined): Promise<unknown>;
  taxes(): Promise<
    Array<{
      id: string;
      name: string | null;
      rate: number;
      appliedTo: string;
      isInclusive: boolean;
      status: string;
    }>
  >;
  updateProduct(id: string, data: Record<string, unknown>): Promise<unknown>;
  deleteEligibilityFilter(productId: string): Promise<'NONE' | 'DELETED'>;
  /** The provider a product belongs to (null when there is no such product). */
  productProviderId(productId: string): Promise<string | null>;
  loanCycle(productId: string): Promise<unknown>;
  activeTerms(providerId: string): Promise<unknown>;
  deliveryAgreement(providerId: string): Promise<unknown>;
  nextDeliveryAgreementVersion(providerId: string): Promise<number>;
  activeDeliveryAgreement(providerId: string): Promise<{ content: string; version: number }>;
}
export const LENDING_CONFIG_STORE = Symbol('LendingConfigStore');
