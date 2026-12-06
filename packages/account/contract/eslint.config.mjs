import { createRequire } from 'node:module';
import { defineConfig } from 'eslint/config';
import shared from '../../eslint-config/base.mjs';

const require = createRequire(new URL('../../../apps/api/package.json', import.meta.url));
const eslint = require('@eslint/js');
const tseslint = require('typescript-eslint');
const prettier = require('eslint-config-prettier/flat');

// Renderer-neutral source with the rules of packages/shared/eslint.config.mjs (apps/web/src/screens/README.md):
// src/**/*.ts, specs excluded. Imports are an allowlist (relative paths in the package, @repo/legal-contract,
// @repo/profile-contract, zod); browser and Node globals, dynamic import(), import('…') types and require() are errors,
// with the limits that config lists. The renderer-neutral spec (test/architecture) lints all of src. Specs sit in test/
// and type-check with test/tsconfig.json, so the typed lint reads both tsconfig projects.
const screensReadme = 'apps/web/src/screens/README.md';
const allowlist = `package 안 상대 경로와 @repo/legal-contract·@repo/profile-contract·zod만 import합니다. ${screensReadme}`;
const rendererGlobals = [
  'window',
  'document',
  'navigator',
  'location',
  'history',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'globalThis',
  'self',
  'process',
];

export default defineConfig([
  {
    ignores: ['dist/**', 'eslint.config.mjs'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  ...shared,
  prettier,
  {
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.json', './test/tsconfig.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/**/__tests__/**', 'src/**/*.{test,spec}.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: String.raw`^(?!\.{1,2}/|zod$|@repo/legal-contract$|@repo/profile-contract$)`,
              message: `packages/account/contract/src는 Next.js·React·React Native·Expo·Node builtin·Web alias·그 밖 package를 import하지 않고 ${allowlist}`,
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...rendererGlobals.map((name) => ({
          name,
          message: `packages/account/contract/src는 browser·Node 전역을 쓰지 않습니다(${name}). 필요한 값은 호출하는 쪽이 인자로 넘깁니다. ${screensReadme}`,
        })),
      ],
      'no-restricted-syntax': [
        'error',
        ...[
          ['ImportExpression', '동적 import()'],
          ['TSImportType', "import('…') type 표현"],
          ["CallExpression[callee.name='require']", 'require()'],
        ].map(([selector, name]) => ({
          selector,
          message: `packages/account/contract/src에서 쓰지 않는 문법입니다(${name}). ${allowlist}`,
        })),
      ],
    },
  },
]);
