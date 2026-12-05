// @ts-check
import eslint from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier/flat';
import tseslint from 'typescript-eslint';

import base from '@repo/eslint-config/base';

// The type-checked rules the API lint applied to the TypeScript contract specs (infra/<component>/test/) before they moved
// out of apps/api/test/operations. The component scripts and their tests are JavaScript modules outside this lint, as
// they were under scripts/.
export default defineConfig([
  globalIgnores(['**/eslint.config.*', '**/*.{js,mjs,cjs}']),
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  ...base,
  prettier,
  {
    languageOptions: {
      sourceType: 'module',
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-floating-promises': 'warn',
      '@typescript-eslint/no-unsafe-argument': 'warn',
    },
  },
]);
