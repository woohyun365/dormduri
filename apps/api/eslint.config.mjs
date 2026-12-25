// @ts-check
import eslint from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

import { readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import prettier from 'eslint-config-prettier/flat';
import shared from '@repo/eslint-config/base';

import {
  judgeFileImports,
  readBaseline,
  readManifest,
} from './test/architecture/contexts/context-graph.support.ts';

// Imports between the modules of src/ are judged by test/architecture/contexts/context-graph.spec.ts from
// context-manifest.json. ESLint keeps the bans that need no graph: forwardRef in every src file, the auth policy exports
// of @repo/account-contract outside auth, and node:fs in spec files.
const contextManifest = JSON.parse(
  readFileSync(join(import.meta.dirname, 'context-manifest.json'), 'utf8'),
);
const authDirectory = contextManifest.contexts.find(({ modules }) => modules.auth).modules.auth;
// Auth policy exports of @repo/account-contract that only auth consumes.
const AUTH_POLICY_EXPORTS = [
  'KNU_EMAIL_DOMAIN',
  'KNU_EMAIL_REGEX',
  'PASSWORD_MIN_LENGTH',
  'PASSWORD_MAX_LENGTH',
  'PASSWORD_PRINTABLE_ASCII_REGEX',
  'SIGNUP_VERIFICATION_CODE_TTL_SECONDS',
  'RESET_PASSWORD_VERIFICATION_CODE_TTL_SECONDS',
  'AUTH_VERIFICATION_GRANT_TTL_SECONDS',
  'AUTH_VERIFICATION_CODE_MAX_ATTEMPTS',
  'LOGIN_FAILURE_LIMIT',
  'LOGIN_LOCKOUT_SECONDS',
  'PasswordStructureErrorCode',
  'PasswordStructureResult',
  'normalizeEmail',
  'passwordMatchesEmailIdentity',
  'validateKnuEmailFormat',
  'parseNewPasswordStructure',
  'parseLoginPasswordInput',
  'validatePasswordStructure',
];
// The graph test judges the whole app; this rule shows its findings on the import while a file is edited.
const boundaryManifest = readManifest(import.meta.dirname);
const boundaryBaseline = readBaseline(import.meta.dirname);
const contextImports = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { finding: '{{message}} (apps/api/README.md 9절)' },
  },
  create: (context) => ({
    Program() {
      const { sourceCode } = context;
      const source = relative(import.meta.dirname, context.filename)
        .split(sep)
        .join('/');
      for (const { start, end, message } of judgeFileImports(
        import.meta.dirname,
        boundaryManifest,
        boundaryBaseline,
        source,
        sourceCode.text,
      )) {
        const loc = {
          start: sourceCode.getLocFromIndex(start),
          end: sourceCode.getLocFromIndex(end),
        };
        context.report({ loc, messageId: 'finding', data: { message } });
      }
    },
  }),
};
const forwardRefBan = {
  name: '@nestjs/common',
  importNames: ['forwardRef'],
  message: 'module 순환을 forwardRef로 우회하지 않습니다. 경계 순서를 고칩니다.',
};
const authPolicyBan = {
  name: '@repo/account-contract',
  importNames: AUTH_POLICY_EXPORTS,
  message: 'auth 정책(email·비밀번호·인증 code·로그인 잠금)은 auth 안에서만 씁니다.',
};
const sourceReadBans = ['node:fs', 'node:fs/promises'].map((name) => ({
  name,
  message:
    '제품 unit spec은 구현 source를 읽지 않습니다. Architecture 또는 operations lane에서 artifact 경계를 검증하세요.',
}));

// Flat config takes the options of the last matching object for a rule, so each object carries its complete list.
const restrictedImports = (files, paths) => ({
  files,
  rules: { 'no-restricted-imports': ['error', { paths }] },
});

export default defineConfig([
  globalIgnores(['**/eslint.config.*', 'src/generated/**', 'dist/**', 'coverage/**']),

  // 기본 ESLint 추천
  eslint.configs.recommended,

  // TS(타입체크 포함) 추천
  ...tseslint.configs.recommendedTypeChecked,

  // 레포 공통 룰(override 최소)
  ...shared,

  // Prettier와 충돌하는 ESLint 룰 끄기
  prettier,

  {
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.jest,
      },
      sourceType: 'module',
      parserOptions: {
        projectService: {
          allowDefaultProject: ['vitest.config.*.ts'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  {
    rules: {
      // Keep this explicit even though recommendedTypeChecked already enables it so
      // no-op type assertions remain lint errors in product and test code.
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-floating-promises': 'warn',
      '@typescript-eslint/no-unsafe-argument': 'warn',
    },
  },
  {
    files: [
      'prisma/seed.js',
      'prisma/seed-data/reference/*.js',
      'prisma/seed-data/fixtures/*.js',
      'prisma/seeds/**/*.js',
    ],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ['test/**/*.cjs'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ['test/support/**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      parserOptions: {
        project: false,
        projectService: false,
      },
    },
  },
  {
    files: [
      'test/stress/http/k6/**/*.js',
      'test/stress/http/k6/**/*.mjs',
      'test/stress/realtime/artillery/**/*.mjs',
      'test/stress/docker/**/*.mjs',
      'test/stress/decisions/**/*.mjs',
      'test/stress/evidence/**/*.mjs',
      'test/stress/reference/**/*.{js,mjs}',
    ],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      globals: {
        ...globals.node,
        __ENV: 'readonly',
        __VU: 'readonly',
        __ITER: 'readonly',
        open: 'readonly',
      },
      parserOptions: {
        project: false,
        projectService: false,
      },
    },
  },
  {
    files: [
      'test/operations/reference-data/reference-seed-scripts.spec.ts',
      'test/operations/reference-data/reference-seed-sql-export.spec.ts',
      'test/integration/support/integration-db.ts',
    ],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
    },
  },

  {
    files: ['src/**/*.ts', 'test/**/*.ts'],
    plugins: { api: { rules: { 'context-imports': contextImports } } },
    rules: { 'api/context-imports': 'error' },
  },

  // Import bans of src files (last, so these options win).
  restrictedImports(['src/**/*.ts'], [forwardRefBan, authPolicyBan]),
  restrictedImports(['src/**/*.spec.ts'], [forwardRefBan, authPolicyBan, ...sourceReadBans]),
  restrictedImports([`src/${authDirectory}/**/*.ts`], [forwardRefBan]),
  restrictedImports([`src/${authDirectory}/**/*.spec.ts`], [forwardRefBan, ...sourceReadBans]),
]);
