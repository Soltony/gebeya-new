import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

/**
 * config, engine and earn-rules run on both sides: the program builder's
 * checks and preview and the Earn page use the frontend copies; the APIs, the
 * approvals and the commission job use these. They must stay one file: only
 * the header line and the `.js` of relative imports may differ.
 */
const here = dirname(fileURLToPath(import.meta.url));
const frontendLib = join(here, '../../../../../frontend/src/features/affiliates/lib');

const normalize = (source: string) =>
  source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .slice(1)
    .join('\n')
    .replace(/from '(\.\/[a-z-]+)\.js';/g, "from '$1';");

describe('affiliate rules shared with the frontend', () => {
  test.each(['config', 'engine', 'earn-rules'])('%s.ts matches the frontend copy', (name) => {
    const backend = readFileSync(join(here, `${name}.ts`), 'utf8');
    const frontend = readFileSync(join(frontendLib, `${name}.ts`), 'utf8');
    expect(normalize(frontend)).toBe(normalize(backend));
  });
});
