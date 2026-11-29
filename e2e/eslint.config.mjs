import eslint from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier/flat';
import tseslint from 'typescript-eslint';

import base from '@repo/eslint-config/base';

const readme = 'e2e/README.md';

// A journey drives the apps through their browsers and APIs. It imports only what tsconfig.json maps (the Web's
// constant and setting modules, the backoffice e2e support); a relative path into an app or the Web's `@/` alias
// would reach screen components and server code.
const appImportPatterns = [
  {
    group: ['../apps/**', '**/apps/**', '@/*', '@/**'],
    message: `최상위 e2e는 tsconfig.json paths가 가리키는 app 상수·설정 module과 백오피스 e2e support만 import합니다. ${readme}`,
  },
];

export default defineConfig([
  globalIgnores(['playwright-report/**', 'test-results/**', 'playwright/**']),
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  ...base,
  prettier,
  {
    rules: {
      'no-restricted-imports': ['error', { patterns: appImportPatterns }],
    },
  },
]);
