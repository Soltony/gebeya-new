import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '#config/app-config.js';
import type { SessionTerminator } from '#core/application/ports/session-terminator.port.js';
import { ErrorCode } from '#core/domain/errors/error-codes.js';
import type { BusinessAudit } from '#modules/gebeya-core/application/business-audit.js';
import type { ApplicationRecord, MerchantProvisioner } from './onboarding.ports.js';
import { TestSignIn } from './test-sign-in.service.js';

const approved = {
  id: 'app-1',
  reference: 'MA-ABC234',
  phone: '251912345678',
  status: 'APPROVED',
  merchantId: 'merchant-1',
  userId: 'user-1',
} as ApplicationRecord;

function setup({ smsBypass = true, userExists = true } = {}) {
  const provisioner: MerchantProvisioner = {
    provision: () => Promise.reject(new Error('unused')),
    newPassword: vi.fn(() =>
      Promise.resolve(
        userExists
          ? { phoneNumber: '0912345678', email: 'shop@example.com', password: 'Temp#Pass2345word' }
          : null,
      ),
    ),
  };
  const sessions: SessionTerminator = { terminateAllForUser: vi.fn(() => Promise.resolve(1)) };
  const audit = { log: vi.fn(() => Promise.resolve()) } as unknown as BusinessAudit;
  const config = { gebeya: { smsBypass } } as AppConfig;
  return {
    service: new TestSignIn(config, provisioner, sessions, audit),
    provisioner,
    sessions,
    audit,
  };
}

describe('TestSignIn (development SMS bypass)', () => {
  it('is offered for an approved application with a merchant user, only under the bypass', () => {
    expect(setup().service.availableFor(approved)).toBe(true);
    expect(setup({ smsBypass: false }).service.availableFor(approved)).toBe(false);
    expect(setup().service.availableFor({ ...approved, userId: null })).toBe(false);
    expect(setup().service.availableFor({ ...approved, status: 'IN_REVIEW' })).toBe(false);
  });

  it('sets a new temporary password, ends the sessions and records who asked', async () => {
    const t = setup();
    await expect(t.service.issue(approved, 'staff-1')).resolves.toEqual({
      phoneNumber: '0912345678',
      email: 'shop@example.com',
      password: 'Temp#Pass2345word',
    });
    expect(t.provisioner.newPassword).toHaveBeenCalledWith('user-1', 'merchant-1', 'staff-1');
    expect(t.sessions.terminateAllForUser).toHaveBeenCalledWith('user-1', 'password_reset');
    expect(t.audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'staff-1',
        action: 'MERCHANT_APPLICATION_TEST_SIGN_IN',
        entityId: 'app-1',
      }),
    );
    expect(JSON.stringify(vi.mocked(t.audit.log).mock.calls)).not.toContain('Temp#Pass2345word');
  });

  it('does not exist without the bypass', async () => {
    const t = setup({ smsBypass: false });
    await expect(t.service.issue(approved, 'staff-1')).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
    expect(t.provisioner.newPassword).not.toHaveBeenCalled();
  });

  it('refuses applications without a merchant user, and users that are gone', async () => {
    await expect(
      setup().service.issue({ ...approved, status: 'APPROVAL_PENDING' }, 'staff-1'),
    ).rejects.toMatchObject({ code: ErrorCode.BUSINESS_RULE_VIOLATION });
    await expect(
      setup().service.issue({ ...approved, userId: null }, 'staff-1'),
    ).rejects.toMatchObject({ code: ErrorCode.BUSINESS_RULE_VIOLATION });
    const gone = setup({ userExists: false });
    await expect(gone.service.issue(approved, 'staff-1')).rejects.toMatchObject({
      code: ErrorCode.BUSINESS_RULE_VIOLATION,
    });
    expect(gone.sessions.terminateAllForUser).not.toHaveBeenCalled();
  });
});
