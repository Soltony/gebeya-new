import { describe, expect, it, vi } from 'vitest';
import type { HandlerRequest } from '#modules/gebeya-core/application/handler-response.js';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import { fetchCustomerRoute } from './fetch-customer.route.js';
import { fetchStatementRoute } from './fetch-statement.route.js';
import { phoneAccountsRoute } from './phone-accounts.route.js';

/*
 * Broken access control (IDOR on bank accounts): a borrower could link any
 * account number to their phone and have that account's customer details and
 * statement figures fetched (the statement figures came back to them), because
 * the server trusted the account the mini app sent. Linking now needs the bank
 * to register the account to the phone; fetching needs the link.
 */

const PHONE = '251900000000'; // fakeScriptDeps' borrower session
const OWN = '1000111';
const SOMEONE_ELSES = '1000999';

const post = (path: string, body: unknown) =>
  new Request(`http://gebeya.local/api/phone-accounts${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as HandlerRequest;

/** The core banking service answering with the given accounts (or an error status). */
function bank(accounts: string[] | null, status = 200) {
  return vi.fn(() =>
    Promise.resolve({
      status,
      json: () =>
        Promise.resolve(accounts ? { details: accounts.map((a) => ({ AccountNumber: a })) } : null),
    } as unknown as Response),
  );
}

function prismaWith(linked: string[]) {
  const tx = {
    phoneAccount: {
      updateMany: vi.fn(() => Promise.resolve({ count: 0 })),
      upsert: vi.fn((args: { create: object }) => Promise.resolve(args.create)),
    },
  };
  return {
    tx,
    phoneAccount: {
      findUnique: vi.fn(
        (args: { where: { phoneNumber_accountNumber: { accountNumber: string } } }) =>
          Promise.resolve(
            linked.includes(args.where.phoneNumber_accountNumber.accountNumber)
              ? { phoneNumber: PHONE }
              : null,
          ),
      ),
    },
    borrower: { create: vi.fn() },
    $transaction: vi.fn((work: (t: typeof tx) => unknown) => work(tx)),
  };
}

describe('POST /phone-accounts: linking an account', () => {
  const link = async (fetch: ReturnType<typeof bank>, accountNumber: string, bypass = false) => {
    const prisma = prismaWith([]);
    const route = phoneAccountsRoute(
      fakeScriptDeps({
        prisma: prisma as never,
        fetch: fetch as never,
        isMiniAppBypassEnabled: () => bypass,
      }),
    );
    const res = await route.POST(post('', { phoneNumber: PHONE, accountNumber, isActive: true }));
    return { status: res.status, prisma };
  };

  it("refuses an account the bank doesn't register to the borrower's phone", async () => {
    const fetch = bank([OWN]);
    const { status, prisma } = await link(fetch, SOMEONE_ELSES);
    expect(status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    // The bank was asked about the session's phone, not one the client chose.
    expect(
      JSON.parse((fetch.mock.calls[0] as unknown as [string, { body: string }])[1].body),
    ).toEqual({
      phoneNumber: PHONE,
    });
  });

  it('links an account the bank registers to the phone', async () => {
    const { status, prisma } = await link(bank([OWN]), OWN);
    expect(status).toBe(200);
    expect(prisma.tx.phoneAccount.upsert).toHaveBeenCalledTimes(1);
  });

  it('links nothing while the bank cannot be asked', async () => {
    for (const fetch of [bank(null, 503), bank(null, 200)]) {
      const { status, prisma } = await link(fetch, OWN);
      expect(status).toBe(502);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    }
  });

  it('skips the bank only in the development bypass', async () => {
    const fetch = bank([]);
    expect((await link(fetch, SOMEONE_ELSES, true)).status).toBe(200);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('fetching customer details and statement figures', () => {
  const deps = (linked: string[]) => {
    const prisma = prismaWith(linked);
    return { prisma, deps: fakeScriptDeps({ prisma: prisma as never }) };
  };

  it('refuses an account not linked to the phone, before fetching anything', async () => {
    const customer = deps([OWN]);
    const res = await fetchCustomerRoute(customer.deps).POST(
      post('/fetch-customer', { phoneNumber: PHONE, accountNumber: SOMEONE_ELSES }),
    );
    expect(res.status).toBe(403);
    expect(customer.prisma.borrower.create).not.toHaveBeenCalled();

    const statement = deps([OWN]);
    const figures = await fetchStatementRoute(statement.deps).POST(
      post('/fetch-statement', { phoneNumber: PHONE, accountNumber: SOMEONE_ELSES }),
    );
    expect(figures.status).toBe(403);
  });

  it("looks the link up for the session's phone", async () => {
    const { prisma, deps: d } = deps([]);
    await fetchStatementRoute(d).POST(
      post('/fetch-statement', { phoneNumber: PHONE, accountNumber: ` ${OWN} ` }),
    );
    expect(prisma.phoneAccount.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { phoneNumber_accountNumber: { phoneNumber: PHONE, accountNumber: OWN } },
      }),
    );
  });
});
