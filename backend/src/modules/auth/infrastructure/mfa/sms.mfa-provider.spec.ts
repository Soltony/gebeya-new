import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '#config/app-config.js';
import type { MfaChallenge } from '#modules/auth/application/ports/auth.ports.js';
import type { User } from '#modules/users/domain/user.entity.js';
import { type ConsoleSmsGateway, SmsMfaProvider } from './sms.mfa-provider.js';

const user = { id: 'u1', phoneNumber: '251911223344' } as User;

function provider(smsBypass: boolean) {
  const texts: string[] = [];
  const gateway = {
    send: vi.fn((_to: string, text: string) => {
      texts.push(text);
      return Promise.resolve();
    }),
  } as unknown as ConsoleSmsGateway;
  const config = { gebeya: { smsBypass } } as AppConfig;
  const sentCode = () => /code is (\d{6})/.exec(texts.at(-1) ?? '')?.[1] ?? '';
  return { mfa: new SmsMfaProvider(gateway, config), sentCode };
}

const challenge = (id: string, state: Record<string, string> | undefined) =>
  ({ id, state }) as unknown as MfaChallenge;

describe('SmsMfaProvider', () => {
  it('names the masked number only, without the bypass', async () => {
    const { mfa, sentCode } = provider(false);
    const started = await mfa.initiate(user, 'c1');
    expect(started.deliveryHint).toBe('Code sent by SMS to ••••3344');
    expect(started.deliveryHint).not.toContain(sentCode());
    await expect(mfa.verify(user, sentCode(), challenge('c1', started.state))).resolves.toBe(true);
  });

  it('shows the code in the hint under the development SMS bypass; the check is unchanged', async () => {
    const { mfa, sentCode } = provider(true);
    const started = await mfa.initiate(user, 'c2');
    expect(started.deliveryHint).toBe(
      `Code sent by SMS to ••••3344. Development code (no SMS sent): ${sentCode()}`,
    );
    await expect(mfa.verify(user, sentCode(), challenge('c2', started.state))).resolves.toBe(true);
    await expect(mfa.verify(user, '000000', challenge('c2', started.state))).resolves.toBe(
      sentCode() === '000000',
    );
  });
});
