import eslint from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier/flat';
import tseslint from 'typescript-eslint';

import base from '@repo/eslint-config/base';

const readme = 'e2e/README.md';

// A journey drives the apps through their browsers and APIs. It imports only what tsconfig.json maps (the Web's
// constant and setting modules, the backoffice e2e support); a relative path into an app or the Web's `@/` alias
// would reach screen components and server code.
const appImportMessage = `최상위 e2e는 tsconfig.json paths가 가리키는 app 상수·설정 module과 백오피스 e2e support만 import합니다. ${readme}`;
const appImportPatterns = [
  { group: ['../apps/**', '**/apps/**', '@/*', '@/**'], message: appImportMessage },
];
// no-restricted-imports reads import and export-from declarations only, so the same rule for a dynamic import() is a
// syntax selector (esquery regex literals take no '/', hence \x2F).
const appDynamicImportSyntax = {
  selector: String.raw`ImportExpression[source.value=/(^|\x2F)apps\x2F|^@\x2F/]`,
  message: `${appImportMessage} 동적 import()도 같습니다.`,
};

export default defineConfig([
  globalIgnores([
    'playwright-report/**',
    'test-results/**',
    'test-results-ops/**',
    'playwright/**',
  ]),
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  ...base,
  prettier,
  {
    rules: {
      'no-restricted-imports': ['error', { patterns: appImportPatterns }],
      'no-restricted-syntax': ['error', appDynamicImportSyntax],
    },
  },
]);
