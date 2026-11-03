import { describe, expect, test, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { catalogScript } from './catalog.script.js';
import { itemImagesScript } from './item-images.script.js';

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** A merchant table of one row; `iconUrl` as stored, or no active merchant at all. */
function logos(merchant: { iconUrl: string | null } | null, updatedAt = new Date(1_000)) {
  const merchantTable = {
    findFirst: vi.fn(() => Promise.resolve(merchant ? { updatedAt } : null)),
    findUnique: vi.fn(() => Promise.resolve(merchant)),
  };
  const prisma = { merchant: merchantTable } as unknown as ScriptDeps['prisma'];
  return { ...itemImagesScript(fakeScriptDeps({ prisma })), merchantTable };
}

describe('merchant logos', () => {
  test('the URL is versioned by the merchant, so a new logo gets a new URL', () => {
    const { merchantLogoUrl } = logos(null);
    expect(merchantLogoUrl('m 1', new Date(1_000))).toBe(
      '/api/marketplace/merchants/m%201/logo?v=1000-2',
    );
  });

  test('a stored data URL is served as image bytes, then from the cache', async () => {
    const { getMerchantLogo, merchantTable } = logos({ iconUrl: PNG }, new Date(2_000));
    const image = await getMerchantLogo('m-png');
    expect(image).toMatchObject({ kind: 'bytes', etag: '"merchant:m-png:2000"' });
    expect(image?.kind === 'bytes' && image.contentType).toMatch(/^image\/(webp|png)$/);

    expect(await getMerchantLogo('m-png')).toBe(image);
    expect(merchantTable.findUnique).toHaveBeenCalledTimes(1);
  });

  test('a linked logo is a redirect', async () => {
    const { getMerchantLogo } = logos({ iconUrl: 'https://cdn.example/logo.png' });
    expect(await getMerchantLogo('m-link')).toEqual({
      kind: 'redirect',
      url: 'https://cdn.example/logo.png',
    });
  });

  test('none for an inactive merchant, a missing logo or an SVG (it could carry script)', async () => {
    expect(await logos(null).getMerchantLogo('m-gone')).toBeNull();
    expect(await logos({ iconUrl: null }).getMerchantLogo('m-none')).toBeNull();
    expect(await logos({ iconUrl: '  ' }).getMerchantLogo('m-blank')).toBeNull();
    expect(
      await logos({ iconUrl: 'data:image/svg+xml;base64,PHN2Zy8+' }).getMerchantLogo('m-svg'),
    ).toBeNull();
  });
});

describe('listActiveMerchantsLean', () => {
  test('lists shops with something sold that way, flags stored logos and never reads them', async () => {
    const findMany = vi.fn(({ where }: { where: { iconUrl?: unknown } }) =>
      Promise.resolve(
        where.iconUrl
          ? [{ id: 'b' }]
          : [
              { id: 'a', name: 'Abebe', updatedAt: new Date(1) },
              { id: 'b', name: 'Beti', updatedAt: new Date(2) },
            ],
      ),
    );
    const prisma = { merchant: { findMany } } as unknown as ScriptDeps['prisma'];
    const { listActiveMerchantsLean } = catalogScript(fakeScriptDeps({ prisma }));

    const merchants = await listActiveMerchantsLean({ sellingOptions: ['DIRECT_ONLY', 'BOTH'] });

    expect(merchants.map((m) => [m.id, m.hasLogo])).toEqual([
      ['a', false],
      ['b', true],
    ]);
    const [list, withLogo] = findMany.mock.calls.map(([args]) => args) as Array<{
      where: Record<string, any>;
      select: Record<string, boolean>;
    }>;
    expect(list!.where).toMatchObject({
      status: 'ACTIVE',
      items: { some: { status: 'ACTIVE', sellingOption: { in: ['DIRECT_ONLY', 'BOTH'] } } },
    });
    expect(list!.select).not.toHaveProperty('iconUrl');
    expect(withLogo!.where.iconUrl).toEqual({ not: null });
    expect(withLogo!.select).toEqual({ id: true });
  });
});
