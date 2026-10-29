import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '#config/app-config.js';
import type { ExternalApiClientFactory } from '#core/infrastructure/external-api/external-api.factory.js';
import { HttpSmsGateway } from './http-sms.gateway.js';

function gateway({ smsUrl, smsBypass }: { smsUrl?: string; smsBypass: boolean }) {
  const request = vi.fn(() => Promise.resolve({ status: 200, text: 'OK' }));
  const factory = { create: vi.fn(() => ({ request })) } as unknown as ExternalApiClientFactory;
  const config = { gebeya: { smsUrl, smsBypass } } as AppConfig;
  return { sms: new HttpSmsGateway(config, factory), request };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('HttpSmsGateway', () => {
  it('sends nothing under the development bypass, even with a gateway, and logs the text', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { sms, request } = gateway({ smsUrl: 'https://sms.example.test/send', smsBypass: true });

    const result = await sms.send('251911223344', 'Your code is 123456', { otp: '123456' });

    expect(result).toEqual({ ok: true, bypassed: true });
    expect(request).not.toHaveBeenCalled();
    const [fields, message] = warn.mock.calls[0]!;
    expect(message).toBe('[DEV SMS] not sent: Your code is 123456');
    // The phone is masked and the otp metadata never reaches the log fields.
    expect(fields).toEqual({ to: '••••3344' });
  });

  it('reports a missing gateway without the bypass', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { sms } = gateway({ smsBypass: false });
    expect(await sms.send('251911223344', 'hello')).toEqual({
      ok: false,
      error: 'SMS_URL env var not set',
    });
  });

  it('posts to the gateway without the bypass', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { sms, request } = gateway({ smsUrl: 'https://sms.example.test/send', smsBypass: false });

    const result = await sms.send('251911223344', 'hello');

    expect(result).toMatchObject({ ok: true, status: 200 });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'POST', form: expect.objectContaining({ text: 'hello' }) }),
    );
  });
});
