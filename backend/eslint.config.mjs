// @ts-check
import eslint from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Cross-boundary imports use the package.json "imports" aliases (#core/*, #modules/*, ...).
// Relative paths are only for files close together inside the same module/layer.
const noDeepRelativeImports = {
  regex: String.raw`^(\.\./){2,}`,
  message: 'Use a "#..." subpath import (see package.json "imports") instead of a deep relative path.',
};

// Other files moved verbatim from the original Gebeya application (pure
// libraries, case bodies of its approval route, its unit tests).
const MOVED_FROM_GEBEYA = [
  'src/modules/loans/domain/{loan-calculator,interest-accrual,penalty-accrual,installment-status,installment-penalty,repayment-due}.ts',
  'src/modules/loans/domain/{inclusive-tax,interest-accrual}.spec.ts',
  'src/modules/repayments/domain/{manual-repayment,pending-payment-status,direct-payment-status}.ts',
  'src/modules/repayments/domain/manual-repayment.spec.ts',
  'src/modules/repayments/infrastructure/manual-repayment-{reversal,serialize,access}.ts',
  'src/modules/marketplace/domain/{order-status,discount-utils}.ts',
  'src/modules/cbs-npl/domain/cbs-types.ts',
  'src/modules/borrowers/domain/statement-utils.ts',
  'src/modules/nib-push/domain/outcome{,.spec}.ts',
  'src/modules/nib-push/infrastructure/crypto{,.spec}.ts',
  'src/modules/telegram/domain/{phone,payment-summary}{,.spec}.ts',
  'src/modules/telegram/infrastructure/{init-data,rate-limit}{,.spec}.ts',
  'src/modules/gebeya-core/infrastructure/{validators,rate-limiter,route-errors}.ts',
  'src/modules/gebeya-core/infrastructure/pwned-failopen.spec.ts',
  'src/modules/gebeya-core/application/{audit-sanitize,schemas}.ts',
  'src/modules/gebeya-core/domain/types.ts',
  'src/modules/change-requests/domain/change-payload.ts',
  'src/modules/{lending-config,scoring,organization}/infrastructure/*.change-handler.ts',
];

// Pure libraries and their unit tests moved verbatim from Loan's Credit_scoring
// branch (customer data fetching for scoring); scripts/ is covered below.
const MOVED_FROM_LOAN = [
  'src/modules/borrowers/domain/{customer-info-payload,data-fetch-settings,statement-figures,statement-parameters}{,.spec}.ts',
  'src/modules/borrowers/domain/statement-utils.spec.ts',
];

const domainRestrictions = {
  patterns: [
    noDeepRelativeImports,
    {
      group: ['@nestjs/*', '@prisma/*', '**/generated/prisma/**', String.raw`\#generated/**`, 'ioredis', 'jose', 'zod', 'express', 'node:*'],
      message: 'Domain layer must not depend on frameworks, ORMs or runtime libraries (principle 5).',
    },
    {
      group: ['**/infrastructure/**', '**/presentation/**', '**/application/**'],
      message: 'Domain layer must not depend on outer layers.',
    },
  ],
};

const applicationRestrictions = {
  patterns: [
    noDeepRelativeImports,
    {
      group: ['@prisma/*', '**/generated/prisma/**', String.raw`\#generated/**`, 'ioredis', 'express'],
      message: 'Application layer depends on ports, never on concrete technology.',
    },
    {
      group: ['**/infrastructure/**', '**/presentation/**'],
      message: 'Application layer must not depend on outer layers.',
    },
  ],
};

export default tseslint.config(
  {
    ignores: ['dist/**', 'coverage/**', 'src/generated/**', 'eslint.config.mjs', 'scripts/**'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  prettier,
  {
    languageOptions: {
      globals: { ...globals.node },
      sourceType: 'module',
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports', disallowTypeAnnotations: false },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-extraneous-class': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  {
    files: ['src/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [noDeepRelativeImports] }] },
  },
  {
    files: ['src/**/domain/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', domainRestrictions] },
  },
  {
    files: ['src/**/application/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', applicationRestrictions] },
  },
  {
    files: ['**/*.spec.ts', 'test/**/*.ts', 'prisma/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
    },
  },
  {
    // In-memory test doubles of modules' ports (used by specs only): they
    // implement async ports synchronously.
    files: ['src/modules/*/testing/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/require-await': 'off',
    },
  },
  {
    // Moved unchanged from the original Gebeya application (route handlers and
    // transaction scripts, see gebeya-core/infrastructure/script-deps.ts). Their
    // loose typing is kept as written; everything else follows the full rule set.
    files: ['src/modules/**/infrastructure/scripts/**/*.ts', ...MOVED_FROM_GEBEYA, ...MOVED_FROM_LOAN],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-base-to-string': 'off',
      '@typescript-eslint/no-floating-promises': 'off',
      '@typescript-eslint/no-redundant-type-constituents': 'off',
      'prefer-const': 'off',
      'no-useless-assignment': 'off',
      'no-empty': 'off',
      'no-useless-escape': 'off',
      'preserve-caught-error': 'off',
      'no-prototype-builtins': 'off',
      '@typescript-eslint/prefer-promise-reject-errors': 'off',
    },
  },
);
