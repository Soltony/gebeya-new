import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

/**
 * The policy and its engine run on both sides: the applicant's form and the
 * builder's checks and test panel use the frontend copies; submissions,
 * approvals and re-evaluations use these. They must stay one file: only the
 * header line and the `.js` of relative imports may differ.
 */
const here = dirname(fileURLToPath(import.meta.url));
const frontendLib = join(here, '../../../../../frontend/src/features/merchant-onboarding/lib');

const normalize = (source: string) =>
  source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .slice(1)
    .join('\n')
    .replace(/from '(\.\/[a-z-]+)\.js';/g, "from '$1';");

describe('registration rules shared with the frontend', () => {
  test.each(['policy', 'engine'])('%s.ts matches the frontend copy', (name) => {
    const backend = readFileSync(join(here, `${name}.ts`), 'utf8');
    const frontend = readFileSync(join(frontendLib, `${name}.ts`), 'utf8');
    expect(normalize(frontend)).toBe(normalize(backend));
  });
});
