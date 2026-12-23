import { createRequire } from 'node:module';
import { defineConfig } from 'eslint/config';
import shared from '../../eslint-config/base.mjs';

const require = createRequire(new URL('../../../apps/api/package.json', import.meta.url));
const eslint = require('@eslint/js');
const tseslint = require('typescript-eslint');
const prettier = require('eslint-config-prettier/flat');

// Domain data-access library (infra.md infra.arch.code-unit, project-graph-boundary.mjs rule 4): server code both
// API apps share, without a framework. src imports relative paths, the notifications contract, the database package and
// node:crypto only. Specs sit next to the source and type-check with test/tsconfig.json.
const allowlist =
  'package 안 상대 경로와 @repo/notifications-contract·@repo/database/*·node:crypto만 import합니다';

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
    ignores: ['src/**/*.{test,spec}.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: String.raw`^(?!\.{1,2}/|@repo/notifications-contract$|@repo/database/(?:client|enums|sql)$|node:crypto$)`,
              message: `packages/notifications/data-access/src는 framework·app·그 밖 package를 import하지 않고 ${allowlist}`,
            },
          ],
        },
      ],
    },
  },
]);
