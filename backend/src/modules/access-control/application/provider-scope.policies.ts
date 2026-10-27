import { Injectable, type OnModuleInit } from '@nestjs/common';
import { AuthorizationService } from '#modules/authorization/application/authorization.service.js';
import type { ScopePolicy } from '#modules/authorization/application/scope-policy.js';

/**
 * Loan-provider scopes of user administration (see withAccessControlGrants):
 * staff tied to a provider manage that provider's accounts (`:provider`) and
 * accounts tied to no provider (`:unassigned`), as the original /api/users did.
 */

/** `:provider` — the account belongs to the caller's loan provider. */
export const ProviderScopePolicy: ScopePolicy = {
  scope: 'provider',
  isSatisfied: (principal, resource) => {
    const provider = principal.attributes['loanProviderId'];
    return !!provider && resource.attributes?.['loanProviderId'] === provider;
  },
  toConstraint: (principal) => {
    const provider = principal.attributes['loanProviderId'];
    return provider ? { loanProviderId: provider } : null;
  },
};

/** `:unassigned` — the account belongs to no loan provider. */
export const UnassignedScopePolicy: ScopePolicy = {
  scope: 'unassigned',
  isSatisfied: (_principal, resource) => resource.attributes?.['loanProviderId'] === null,
  toConstraint: () => ({ loanProviderId: null }),
};

@Injectable()
export class ProviderScopePolicies implements OnModuleInit {
  constructor(private readonly authz: AuthorizationService) {}

  onModuleInit(): void {
    this.authz.registerPolicy(ProviderScopePolicy);
    this.authz.registerPolicy(UnassignedScopePolicy);
  }
}
