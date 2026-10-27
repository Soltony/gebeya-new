import bcrypt from 'bcryptjs';
import { PrismaService } from '#core/infrastructure/prisma/prisma.service.js';
import { unique, useApi, type ApiClient } from './support/api.js';

/**
 * Gebeya's Access Control screen merged into AppCore's Users and Roles &
 * permissions: a role's access-control flags open them, provider staff manage
 * only their provider's (and unassigned) accounts, only a Super Admin manages a
 * Super Admin account, and the original endpoints the Branch / Districts pages
 * keep using refuse accounts outside their reach.
 */

const api = useApi();
const PASSWORD = 'Gebeya!Staff2026';
const phone = () => `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const flags = (actions: string[]) =>
  Object.fromEntries(['create', 'read', 'update', 'delete'].map((a) => [a, actions.includes(a)]));

interface Seeded {
  id: string;
  phoneNumber: string;
}

let db: PrismaService['client'];
let p1: string;
let p2: string;
let superAdmin: Seeded;
let providerAdmin: Seeded;
let branchClerk: Seeded;
let ownStaff: Seeded;
let otherStaff: Seeded;
let unassigned: Seeded;
let reporterRole: { id: string; code: string };
let providerAdminRole: string;

async function staffAccount(
  roleId: string,
  extra: { loanProviderId?: string; branchId?: string } = {},
): Promise<Seeded> {
  const phoneNumber = phone();
  return db.user.create({
    data: {
      fullName: `Staff ${phoneNumber}`,
      email: `${unique('staff')}@nib.et`,
      phoneNumber,
      password: await bcrypt.hash(PASSWORD, 10),
      passwordChangeRequired: false,
      status: 'Active',
      roleId,
      ...extra,
    },
    select: { id: true, phoneNumber: true },
  });
}

const role = (name: string, permissions: Record<string, unknown>) =>
  db.role.create({
    data: { name, permissions: JSON.stringify(permissions) },
    select: { id: true, name: true },
  });

const provider = async (name: string) =>
  (
    await db.loanProvider.create({
      data: {
        name,
        icon: 'Landmark',
        colorHex: '#FEB914',
        displayOrder: 99,
        startingCapital: 0,
        initialBalance: 0,
      },
      select: { id: true },
    })
  ).id;

beforeAll(async () => {
  db = api.app.get(PrismaService).client;
  p1 = await provider(unique('Provider A '));
  p2 = await provider(unique('Provider B '));

  const superRole = await db.role.findFirstOrThrow({ where: { name: 'Super Admin' } });
  const admin = await role(unique('AC Provider Admin '), {
    'access-control': flags(['create', 'read', 'update', 'delete']),
    reports: flags(['read']),
  });
  providerAdminRole = admin.id;
  const reporter = await role(unique('AC Reporter '), { reports: flags(['read']) });
  reporterRole = { id: reporter.id, code: reporter.name.toUpperCase().replace(/[^A-Z0-9]+/g, '_') };
  const clerk = await role(unique('AC Branch Clerk '), { branch: flags(['read', 'update']) });

  const district = await db.district.create({ data: { name: unique('District ') } });
  const branch = await db.branch.create({
    data: { name: unique('Branch '), districtId: district.id },
  });

  superAdmin = await staffAccount(superRole.id);
  providerAdmin = await staffAccount(admin.id, { loanProviderId: p1 });
  branchClerk = await staffAccount(clerk.id, { branchId: branch.id });
  ownStaff = await staffAccount(reporter.id, { loanProviderId: p1 });
  otherStaff = await staffAccount(reporter.id, { loanProviderId: p2 });
  unassigned = await staffAccount(reporter.id);
});

describe('users and roles pages opened by Access Control flags', () => {
  let admin: ApiClient;
  beforeAll(async () => {
    admin = await api.as(providerAdmin.phoneNumber, PASSWORD);
  });

  it('carries provider-scoped user administration in the session', async () => {
    const me = await admin.get<{ permissions: string[] }>('/api/v1/users/me');
    expect(me.status).toBe(200);
    expect(me.body.data.permissions).toEqual(
      expect.arrayContaining([
        'access-control:read',
        'roles:read',
        'users:read:provider',
        'users:read:unassigned',
      ]),
    );
    expect(me.body.data.permissions).not.toContain('users:read');
  });

  it('lists only the provider’s and unassigned accounts', async () => {
    const list = await admin.get<Array<{ id: string; loanProviderId: string | null }>>(
      '/api/v1/users?pageSize=100',
    );
    expect(list.status).toBe(200);
    const ids = list.body.data.map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining([ownStaff.id, unassigned.id]));
    expect(ids).not.toContain(otherStaff.id);
    expect(list.body.data.every((u) => u.loanProviderId === null || u.loanProviderId === p1)).toBe(
      true,
    );
    expect((await admin.get(`/api/v1/users/${otherStaff.id}`)).status).toBe(403);
    expect((await admin.get('/api/v1/roles')).status).toBe(200);
  });

  it('creates accounts for its own provider only, with the original messages', async () => {
    const body = (loanProviderId: string) => {
      const p = phone();
      return {
        username: p,
        phoneNumber: p,
        fullName: 'New Provider Staff',
        email: `${unique('new')}@nib.et`,
        password: 'Kx9#mPq2Lw!7zT',
        loanProviderId,
        roles: [reporterRole.code],
      };
    };
    const key = () => ({ 'Idempotency-Key': unique('create') });
    const refused = await admin.post('/api/v1/users', body(p2), key());
    expect(refused.status).toBe(403);
    expect(refused.body.error?.message).toBe('You can only create users for your own provider.');

    const created = await admin.post<{ loanProviderId: string }>('/api/v1/users', body(p1), key());
    expect(created.status).toBe(201);
    expect(created.body.data.loanProviderId).toBe(p1);

    const options = await admin.get<Array<{ value: string }>>('/api/v1/options/loan-providers');
    expect(options.body.data.map((o) => o.value)).toEqual([p1]);
  });

  it('never manages a Super Admin account', async () => {
    const target = await admin.get<{ version: number }>(`/api/v1/users/${superAdmin.id}`);
    expect(target.status).toBe(200); // unassigned accounts are visible, as before
    const edit = await admin.patch(`/api/v1/users/${superAdmin.id}`, {
      version: target.body.data.version,
      phoneNumber: phone(),
    });
    expect(edit.status).toBe(403);
    expect(edit.body.error?.message).toBe('Only a Super Admin can manage a Super Admin account.');
    expect((await admin.post(`/api/v1/users/${superAdmin.id}/reset-password`, {})).status).toBe(
      403,
    );
  });

  it('resets a password to a generated one sent by SMS (logged when no gateway is set)', async () => {
    const reset = await admin.post<{ smsSent: boolean }>(
      `/api/v1/users/${ownStaff.id}/reset-password`,
      {},
    );
    expect(reset.status).toBe(200);
    expect(typeof reset.body.data.smsSent).toBe('boolean');
  });

  it('signs a role’s members out when its permissions change', async () => {
    const root = await api.as(superAdmin.phoneNumber, PASSWORD);
    const current = await root.get<{ version: number; permissions: string[] }>(
      `/api/v1/roles/${providerAdminRole}`,
    );
    const changed = await root.patch(`/api/v1/roles/${providerAdminRole}`, {
      version: current.body.data.version,
      permissions: [...current.body.data.permissions, 'tax:read'],
    });
    expect(changed.status).toBe(200);
    expect((await admin.get('/api/v1/users/me')).status).toBe(401);
  });
});

describe('the original endpoints of the Branch and Districts pages', () => {
  it('lists roles read-only and leaves deleted ones out', async () => {
    const root = await api.as(superAdmin.phoneNumber, PASSWORD);
    const gone = await role(unique('AC Deleted '), { reports: flags(['read']) });
    await db.role.update({ where: { id: gone.id }, data: { deletedAt: new Date() } });
    const roles = await root.get<Array<{ id: string }>>('/api/v1/access-control/roles');
    expect(roles.status).toBe(200);
    expect(roles.body.data.map((r) => r.id)).not.toContain(gone.id);
    expect((await root.post('/api/v1/access-control/roles', { name: 'x' })).status).toBe(404);
  });

  it('refuse a branch clerk changing accounts outside the branch (Super Admin takeover)', async () => {
    const clerk = await api.as(branchClerk.phoneNumber, PASSWORD);
    const viaUsers = await clerk.put('/api/v1/access-control/users', {
      id: superAdmin.id,
      phoneNumber: phone(),
    });
    expect(viaUsers.status).toBe(403);
    const viaBranchStaff = await clerk.put('/api/v1/access-control/branch-users', {
      id: superAdmin.id,
      phoneNumber: phone(),
    });
    expect(viaBranchStaff.status).toBe(404);
    const unchanged = await db.user.findUniqueOrThrow({ where: { id: superAdmin.id } });
    expect(unchanged.phoneNumber).toBe(superAdmin.phoneNumber);
  });
});
