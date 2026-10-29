import { describe, expect, it, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import { deliveryOtpRoute } from './delivery-otp.route.js';

const BORROWER = '251900000000';

/** Just enough Prisma for sending a delivery code. */
function fakePrisma() {
  const codes: Array<{ orderId: string; code: string }> = [];
  return {
    codes,
    prisma: {
      order: {
        findUnique: () =>
          Promise.resolve({ id: 'o1', status: 'ON_DELIVERY', borrowerId: BORROWER, borrower: {} }),
      },
      deliveryOtp: {
        updateMany: () => Promise.resolve({ count: 0 }),
        create: ({ data }: { data: { orderId: string; code: string } }) => {
          codes.push(data);
          return Promise.resolve(data);
        },
      },
    },
  };
}

async function sendCode(smsBypass: boolean) {
  const { prisma, codes } = fakePrisma();
  const sendSms = vi.fn(() => Promise.resolve({ ok: true }));
  const route = deliveryOtpRoute(
    fakeScriptDeps({
      prisma: prisma as never,
      sendSms,
      isSmsBypassEnabled: () => smsBypass,
    }),
  );
  const res = await route.POST({ json: () => Promise.resolve({ orderId: 'o1' }) } as never);
  return { status: res.status, body: res.body, codes, sendSms };
}

describe('delivery OTP', () => {
  it('texts the code and keeps it off the response', async () => {
    const { status, body, codes, sendSms } = await sendCode(false);
    expect(status).toBe(200);
    expect(body).toEqual({ success: true, message: 'OTP sent successfully' });
    expect(sendSms).toHaveBeenCalledWith(
      BORROWER,
      expect.stringContaining(codes[0]!.code),
      expect.anything(),
    );
  });

  it('returns the code under the development SMS bypass', async () => {
    const { body, codes } = await sendCode(true);
    expect(body).toEqual({
      success: true,
      message: 'OTP sent successfully',
      devCode: codes[0]!.code,
    });
  });
});
