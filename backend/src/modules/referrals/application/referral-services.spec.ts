import { beforeEach, describe, expect, it } from 'vitest';
import { CheckoutReferralRefused } from '#modules/marketplace/application/checkout-referrals.port.js';
import { referralRulesSchema } from './referral-rules.schema.js';
import {
  FakeCustomerDirectory,
  FakeReferralStore,
  audit,
  changeRequests,
  staff,
} from '../testing/fakes.js';
import { AffiliateService } from './affiliate.service.js';
import { AttributionService } from './attribution.service.js';
import { ReferralRulesService, type RulesChangePayload } from './referral-rules.service.js';

const tx = {};
const BUYER = '251922000002';

let store: FakeReferralStore;
let customers: FakeCustomerDirectory;
let changes: ReturnType<typeof changeRequests>;
let rules: ReferralRulesService;
let attribution: AttributionService;
let affiliates: AffiliateService;

beforeEach(() => {
  store = new FakeReferralStore().withRules({ enabled: true });
  customers = new FakeCustomerDirectory();
  changes = changeRequests();
  rules = new ReferralRulesService(store, changes, audit());
  attribution = new AttributionService(store, customers, rules);
  affiliates = new AffiliateService(store, customers, rules, audit());
});

describe('attribution per order', () => {
  it('records each order independently: different affiliates, and the same one again', async () => {
    const ali = store.withAffiliate({ customerId: '251911000001', code: 'ALI123' });
    const beti = store.withAffiliate({
      customerId: '251911000009',
      code: 'BETI456',
      name: 'Beti Alemu',
    });

    await attribution.attach(
      { buyerId: BUYER, code: 'ALI123', paymentType: 'DIRECT', orderId: 'ORD001' },
      tx,
    );
    await attribution.attach(
      { buyerId: BUYER, code: 'beti456', paymentType: 'BNPL', orderId: 'ORD002' },
      tx,
    );
    await attribution.attach(
      { buyerId: BUYER, code: 'ALI123', paymentType: 'DIRECT', orderId: 'ORD003' },
      tx,
    );

    expect(
      store.referrals.map((r) => [r.orderId, r.affiliateId, r.codeUsed, r.paymentType]),
    ).toEqual([
      ['ORD001', ali.id, 'ALI123', 'DIRECT'],
      ['ORD002', beti.id, 'BETI456', 'BNPL'],
      ['ORD003', ali.id, 'ALI123', 'DIRECT'],
    ]);
    expect(store.referrals.every((r) => r.ruleVersion === 1 && r.customerId === BUYER)).toBe(true);
  });

  it('allows only one code per order', async () => {
    store.withAffiliate({ customerId: '251911000001', code: 'ALI123' });
    store.withAffiliate({ customerId: '251911000009', code: 'BETI456' });
    await attribution.attach(
      { buyerId: BUYER, code: 'ALI123', paymentType: 'DIRECT', orderId: 'ORD001' },
      tx,
    );
    await expect(
      attribution.attach(
        { buyerId: BUYER, code: 'BETI456', paymentType: 'DIRECT', orderId: 'ORD001' },
        tx,
      ),
    ).rejects.toThrow(/Unique/);
  });

  it('refuses invalid and malformed codes', async () => {
    await expect(
      attribution.check({ buyerId: BUYER, code: 'NOPE99', paymentType: 'DIRECT' }),
    ).rejects.toThrow(CheckoutReferralRefused);
    await expect(
      attribution.check({ buyerId: BUYER, code: '!!', paymentType: 'DIRECT' }),
    ).rejects.toMatchObject({
      status: 400,
    });
  });

  it('refuses a self-referral through a linked phone number', async () => {
    store.withAffiliate({ customerId: '251911000001', code: 'ALI123' });
    customers.links = [[BUYER, '251911000001']];
    await expect(
      attribution.check({ buyerId: BUYER, code: 'ALI123', paymentType: 'DIRECT' }),
    ).rejects.toMatchObject({ message: 'You can’t use your own referral code.', status: 403 });
  });

  it('re-checks when attaching: a code deactivated after the check is refused with the order', async () => {
    const ali = store.withAffiliate({ customerId: '251911000001', code: 'ALI123' });
    await expect(
      attribution.check({ buyerId: BUYER, code: 'ALI123', paymentType: 'DIRECT' }),
    ).resolves.toEqual({
      affiliateName: 'Ali M.',
    });
    ali.status = 'INACTIVE';
    await expect(
      attribution.attach(
        { buyerId: BUYER, code: 'ALI123', paymentType: 'DIRECT', orderId: 'ORD001' },
        tx,
      ),
    ).rejects.toThrow(CheckoutReferralRefused);
    expect(store.referrals).toHaveLength(0);
  });

  it('counts the daily limit per code', async () => {
    store.versions = [];
    store.withRules({ enabled: true, maxReferredOrdersPerAffiliatePerDay: 2 });
    store.withAffiliate({ customerId: '251911000001', code: 'ALI123' });
    for (const orderId of ['O1', 'O2'])
      await attribution.attach(
        { buyerId: BUYER, code: 'ALI123', paymentType: 'DIRECT', orderId },
        tx,
      );
    await expect(
      attribution.attach(
        { buyerId: BUYER, code: 'ALI123', paymentType: 'DIRECT', orderId: 'O3' },
        tx,
      ),
    ).rejects.toMatchObject({ status: 429 });
  });
});

describe('affiliate registration', () => {
  it('registers an eligible customer with a generated code, named as on the bank account', async () => {
    customers.names[BUYER] = 'ABEBE KEBEDE';
    const affiliate = await affiliates.registerSelf(BUYER);
    expect(affiliate).toMatchObject({
      customerId: BUYER,
      source: 'SELF',
      status: 'ACTIVE',
      name: 'Abebe Kebede',
    });
    expect(affiliate.code).toMatch(/^[A-Z2-9]{7}$/);
    await expect(affiliates.registerSelf(BUYER)).rejects.toThrow(/already have a referral code/);
  });

  it('retries a generated code that is already taken', async () => {
    const original = store.createAffiliate.bind(store);
    let calls = 0;
    store.createAffiliate = async (input) => {
      calls++;
      if (calls === 1) store.takenCodes.add(input.code);
      return original(input);
    };
    await affiliates.registerSelf(BUYER);
    expect(calls).toBe(2);
  });

  it('refuses customers who are not eligible, with the reason', async () => {
    customers.facts_[BUYER] = { isNpl: true };
    await expect(affiliates.registerSelf(BUYER)).rejects.toThrow(/long overdue/);
  });

  it('shows the customer their code, or whether they can get one', async () => {
    const before = await affiliates.forCustomer(BUYER);
    expect(before).toMatchObject({ open: true, affiliate: null, registration: { eligible: true } });
    await affiliates.registerSelf(BUYER);
    const after = await affiliates.forCustomer(BUYER);
    expect(after.affiliate).toMatchObject({ source: 'SELF', status: 'ACTIVE' });
    expect(after.registration).toBeNull();
    expect(after.howItWorks.join(' ')).toMatch(/Only you earn points/);
  });

  it('lets staff add an agent with a linked customer account, by a local phone number', async () => {
    customers.names['251911223344'] = 'TESFAYE AGENT';
    const agent = await affiliates.addByStaff(staff('admin1'), {
      phone: '0911223344',
      code: 'tesfa10',
    });
    expect(agent).toMatchObject({
      customerId: '251911223344',
      code: 'TESFA10',
      source: 'ADMIN',
      createdById: 'admin1',
      name: 'Tesfaye Agent',
    });
  });

  it('refuses agents without a linked customer account, bad phones and reserved codes', async () => {
    customers.facts_['251911223344'] = { hasLinkedAccount: false };
    await expect(affiliates.addByStaff(staff('admin1'), { phone: '0911223344' })).rejects.toThrow(
      /no linked bank account/,
    );
    await expect(affiliates.addByStaff(staff('admin1'), { phone: '12345' })).rejects.toThrow(
      /valid Ethiopian/,
    );
    await expect(
      affiliates.addByStaff(staff('admin1'), { phone: '0911999999', code: 'NIBAGENT' }),
    ).rejects.toThrow(/reserved/);
  });

  it('deactivates with a reason and reactivates, immediately', async () => {
    const ali = store.withAffiliate({ customerId: '251911000001', code: 'ALI123' });
    await expect(
      affiliates.setStatus(staff('admin1'), ali.id, { status: 'INACTIVE' }),
    ).rejects.toThrow(/reason/);
    const off = await affiliates.setStatus(staff('admin1'), ali.id, {
      status: 'INACTIVE',
      reason: 'Fraud check',
    });
    expect(off).toMatchObject({
      status: 'INACTIVE',
      statusReason: 'Fraud check',
      statusChangedById: 'admin1',
    });
    const on = await affiliates.setStatus(staff('admin2'), ali.id, { status: 'ACTIVE' });
    expect(on.status).toBe('ACTIVE');
  });
});

describe('earning rules through maker–checker', () => {
  it('submits a change with a plain-words summary, and publishes it on approval', async () => {
    const config = referralRulesSchema.parse({ enabled: true, holdDays: 10 });
    const { id, summary } = await rules.submitChange(staff('maker'), { config });
    expect(summary).toEqual([expect.stringMatching(/Return window: 7 .* → Return window: 10/)]);
    const payload = (changes.submitted[0] as { payload: RulesChangePayload }).payload;
    expect(payload.original.version).toBe(1);

    const published = await rules.applyChange(payload, id, 'maker', 'checker');
    expect(published.version).toBe(2);
    expect((await rules.current()).rules.holdDays).toBe(10);
  });

  it('refuses invalid rules, no change, and a second pending change', async () => {
    await expect(rules.submitChange(staff('maker'), { config: { holdDays: 500 } })).rejects.toThrow(
      /problems/,
    );
    await expect(rules.submitChange(staff('maker'), { config: { enabled: true } })).rejects.toThrow(
      /Nothing has changed/,
    );
    (
      changes.hasPending as unknown as { mockResolvedValue: (v: boolean) => void }
    ).mockResolvedValue(true);
    await expect(
      rules.submitChange(staff('maker'), { config: { enabled: false } }),
    ).rejects.toThrow(/already waiting/);
  });

  it('refuses to apply a change made against an older version', async () => {
    const config = referralRulesSchema.parse({ enabled: true, holdDays: 3 });
    await rules.submitChange(staff('maker'), { config });
    const payload = (changes.submitted[0] as { payload: RulesChangePayload }).payload;
    store.withRules({ enabled: true, holdDays: 5 }); // version 2 published meanwhile
    await expect(rules.applyChange(payload, 'chg-1', 'maker', 'checker')).rejects.toThrow(
      /changed after/,
    );
  });
});
