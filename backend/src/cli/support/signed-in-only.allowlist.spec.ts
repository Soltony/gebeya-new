import 'reflect-metadata';
import { readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { INestApplicationContext } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';
import { collectRoutes } from './routes.js';

/*
 * Broken access control regression guard (VA finding, CWE-285).
 *
 * The finding: merchant and approval reads were declared @AuthenticatedOnly(),
 * so a role granting nothing (no_perm) read them with a direct API call while
 * the UI showed "Access Denied". An endpoint open to every signed-in staff user
 * must be self-service (the caller's own data) or filter by permission itself.
 *
 * Every such endpoint of the API is listed below with the reason it is safe. A
 * new @AuthenticatedOnly() endpoint fails this test until it is reviewed and
 * added here; an endpoint that serves the data of a screen needs the screen's
 * permission instead (@RequirePermissions / @RequireAnyPermission).
 */
const SIGNED_IN_ONLY: Readonly<Record<string, string>> = {
  'GET /api/v1/access-control/me': "the caller's own role flags and scope",
  'POST /api/v1/access-control/pwned-password':
    'checks a password the caller types; returns no data',
  'GET /api/v1/account/activity': "the caller's own activity",
  'GET /api/v1/account/activity/summary': "the caller's own activity",
  'POST /api/v1/account/mfa/disable': "the caller's own MFA",
  'POST /api/v1/account/mfa/totp/confirm': "the caller's own MFA",
  'POST /api/v1/account/mfa/totp/setup': "the caller's own MFA",
  'POST /api/v1/account/password': "the caller's own password",
  'GET /api/v1/account/sessions': "the caller's own sessions",
  'DELETE /api/v1/account/sessions/:id': "the caller's own sessions",
  'POST /api/v1/account/sessions/revoke-others': "the caller's own sessions",
  'GET /api/v1/admin/providers': "providers' names, icons and colours for the admin layout",
  'GET /api/v1/approvals':
    'filtered to the caller: requests they may decide, made or decided (all: approvals:read)',
  'GET /api/v1/approvals/:id': 'maker, checker or eligible checker only (404 otherwise)',
  'POST /api/v1/approvals/:id/cancel': 'the maker only',
  'GET /api/v1/approvals/summary': "the caller's own counters",
  'POST /api/v1/auth/logout': "the caller's own session",
  'GET /api/v1/auth/me': "the caller's own profile",
  'GET /api/v1/auth/session': "the caller's own session",
  'POST /api/v1/change-requests':
    'the use case checks the permission of the entity type changed (canEntity)',
  'GET /api/v1/change-requests/:id':
    "the handler checks the approvals flags of the change's own queue",
  'GET /api/v1/change-requests/mine/merchant-portal': "the caller's own changes",
  'GET /api/v1/documents': 'the document sources the caller may read',
  'GET /api/v1/documents/:source/:id/pdf': "DocumentsService enforces the source's permissions",
  'POST /api/v1/documents/:source/:id/send':
    "DocumentsService enforces the source's permissions and documents:send",
  'GET /api/v1/lending/providers': 'Super Admin: all; provider staff: their own; others: none',
  'GET /api/v1/notifications': "the caller's own notifications",
  'GET /api/v1/notifications/:id': "the caller's own notifications",
  'POST /api/v1/notifications/actions': "the caller's own notifications",
  'GET /api/v1/notifications/preferences': "the caller's own preferences",
  'PUT /api/v1/notifications/preferences': "the caller's own preferences",
  'GET /api/v1/notifications/summary': "the caller's own notifications",
  'GET /api/v1/options': 'the option sources the caller may read',
  'GET /api/v1/options/:source': "OptionsService enforces the source's permissions",
  'GET /api/v1/reference-data/lookups/:type': 'dropdown values (no records)',
  'GET /api/v1/settings/public': 'branding and display formats',
  'GET /api/v1/users/me': "the caller's own profile",
  'PATCH /api/v1/users/me': "the caller's own name and phone",
};

type Controller = abstract new (...args: never[]) => object;

const MODULES_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../modules');

function controllerFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return controllerFiles(path);
    return name.endsWith('.controller.ts') ? [path] : [];
  });
}

/** Every exported controller class of the modules. */
async function allControllers(): Promise<Controller[]> {
  const found = new Set<Controller>();
  for (const file of controllerFiles(MODULES_DIR)) {
    const exports = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
    for (const value of Object.values(exports)) {
      if (typeof value === 'function' && Reflect.hasMetadata(PATH_METADATA, value)) {
        found.add(value as Controller);
      }
    }
  }
  return [...found];
}

/** The application context collectRoutes reads the controllers from. */
function appWith(controllers: Controller[]): INestApplicationContext {
  const module = { controllers: new Map(controllers.map((c, i) => [`c${i}`, { metatype: c }])) };
  return { get: () => new Map([['all', module]]) } as unknown as INestApplicationContext;
}

const routes = collectRoutes(appWith(await allControllers()), {
  apiPrefix: 'api',
  defaultVersion: '1',
  unprefixed: [],
});
const key = (r: { method: string; path: string }) => `${r.method} ${r.path}`;

describe('endpoints open to every signed-in staff user', () => {
  it('found the API (the controllers were collected)', () => {
    expect(routes.length).toBeGreaterThan(300);
  });

  it('are all reviewed self-service endpoints', () => {
    const unreviewed = routes
      .filter((r) => r.access.kind === 'authenticated' && !(key(r) in SIGNED_IN_ONLY))
      .map((r) => `${key(r)} (${r.controller}.${r.handler})`);
    expect(unreviewed).toEqual([]);
  });

  it('are still signed-in only, as reviewed (the list follows the code)', () => {
    const current = new Map(routes.map((r) => [key(r), r.access.kind]));
    const stale = Object.keys(SIGNED_IN_ONLY).filter((k) => current.get(k) !== 'authenticated');
    expect(stale).toEqual([]);
  });

  it('include none of the merchant, inventory or approval policy reads of the finding', () => {
    const reported = routes.filter(
      (r) =>
        /^\/api\/v1\/(merchants|inventory)(\/|$)/.test(r.path) ||
        ['/api/v1/approvals/policy', '/api/v1/approvals/pending'].includes(r.path),
    );
    expect(reported.length).toBeGreaterThan(10);
    for (const route of reported) expect(route.access.kind, key(route)).toBe('restricted');
  });
});
