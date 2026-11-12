import { describe, expect, it, vi } from 'vitest';
import type { Principal } from '#core/application/security/principal.js';
import { ForbiddenError } from '#core/domain/errors/app-error.js';
import { ProviderScopePolicy } from '#modules/access-control/application/provider-scope.policies.js';
import { AuthorizationService } from '#modules/authorization/application/authorization.service.js';
import { staffPrincipal } from '#modules/authorization/testing/guard-harness.js';
import type { ApprovalGateService } from './approval-gate.service.js';
import type { ApprovalRepository } from './approval.repository.js';
import { ApprovalUseCases } from './approval.use-cases.js';

function useCases() {
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const authz = new AuthorizationService(audit);
  authz.registerPolicy(ProviderScopePolicy);
  const pendingResourceIds = vi.fn((_type: string, _ids: string[]) =>
    Promise.resolve(new Map([['r-1', 'approval-1']])),
  );
  const repo = { pendingResourceIds } as unknown as ApprovalRepository;
  const approvals = new ApprovalUseCases(
    repo,
    {} as never,
    {} as never,
    audit,
    {} as unknown as ApprovalGateService,
    authz,
  );
  return { approvals, pendingResourceIds, audit };
}

describe('ApprovalUseCases.pendingFor (pending-change badges)', () => {
  const ask = (principal: Principal, type: string) => {
    const { approvals, pendingResourceIds, audit } = useCases();
    return {
      result: approvals.pendingFor(principal, type, ['r-1']),
      pendingResourceIds,
      audit,
    };
  };

  it('answers whoever may read the records of that type', async () => {
    await expect(ask(staffPrincipal(['users:read']), 'User').result).resolves.toEqual(
      new Map([['r-1', 'approval-1']]),
    );
    await expect(ask(staffPrincipal(['roles:read']), 'Role').result).resolves.toBeInstanceOf(Map);
    await expect(
      ask(staffPrincipal(['reference-data:read']), 'ReferenceDataItem').result,
    ).resolves.toBeInstanceOf(Map);
  });

  it("answers provider staff, whose user access is scoped to their provider's accounts", async () => {
    const providerAdmin = staffPrincipal(
      ['roles:read', 'users:read:provider', 'users:read:unassigned'],
      { loanProviderId: 'p-1' },
    );
    await expect(ask(providerAdmin, 'User').result).resolves.toBeInstanceOf(Map);
  });

  it('refuses, audits and reads nothing for callers without that read access', async () => {
    for (const [permissions, type] of [
      [[], 'User'],
      [['users:read'], 'Role'],
      [['roles:read'], 'ReferenceDataItem'],
      [['merchants:read'], 'User'],
      // Any other record type needs the read-all approvals permission.
      [['users:read', 'roles:read', 'reference-data:read'], 'Tax'],
      [['users:read'], 'constructor'],
      [['users:read'], '__proto__'],
    ] as const) {
      const { result, pendingResourceIds, audit } = ask(staffPrincipal(permissions), type);
      await expect(result, `${type} with ${permissions.join(',')}`).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      expect(pendingResourceIds).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'AUTHZ_DENIED' }),
      );
    }
  });

  it('answers the read-all approvals permission for every record type', async () => {
    await expect(ask(staffPrincipal(['approvals:read']), 'Tax').result).resolves.toBeInstanceOf(
      Map,
    );
    await expect(ask(staffPrincipal(['*']), 'User').result).resolves.toBeInstanceOf(Map);
  });
});
