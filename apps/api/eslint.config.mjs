// @ts-check
import eslint from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import prettier from 'eslint-config-prettier/flat';
import shared from '@repo/eslint-config/base';

// Module import boundaries for apps/api/src (no-restricted-imports).
// - Account modules: accounts ← auth·profiles·retention ← members, account-lifecycle on top. A lower module
//   does not import a higher one; modules on the same tier meet only through two public ports (auth access,
//   retention participation). A higher module may import a lower module's internals, except that members and
//   account-lifecycle do not reach retained payload disclosure.
// - The retention contract (retention/catalogue: the retention catalogue and its periods; retention/disposal: the
//   disposal task port; pure code that imports nothing from src/) is open to every module, so each data owner
//   reads its periods from one place and hands its disposal tasks to the retention sweep.
// - Outside the account modules (feature and shared modules) code enters through members, the auth access
//   port, the retention participation port (features whose rows go to the retained vault), the retention contract
//   and the account deletion hold source port (features that own a hold source).
// - Account module files that import feature modules are fixed to a baseline list; the list must not grow.
//   account-lifecycle, on top, is outside the list (it gathers the deletion hold sources).
// - Assembly roots (app.module.ts, main.ts, the config registry and lifecycle) are outside these rules.
// Flat config takes the options of the last matching object for a rule, so each object carries the complete
// list for its files, including the spec-wide node:fs ban and the forwardRef ban. Relative specifiers are
// matched with the exact number of `../` that reaches src/ for the file depth, so a feature subfolder named
// like a module (chat/retention, profiles/identity) is not mistaken for that module.
const ACCOUNT_MODULES = [
  'accounts',
  'auth',
  'profiles',
  'retention',
  'members',
  'account-lifecycle',
];
const SHARED_MODULES = [
  'platform',
  'config',
  'privacy',
  'identity',
  'legal',
  'background-jobs',
  'realtime',
];
const NON_FEATURE_TOPS = [...ACCOUNT_MODULES, ...SHARED_MODULES, 'lifecycle', 'generated'];
const RETENTION_ARCHIVE_FEATURES = ['chat', 'matches', 'season-participants'];
const DELETION_HOLD_SOURCE_FEATURES = ['chat', 'season-participants', 'social-safety', 'support'];
// Deepest directory level of a src/ file, so a file at any depth gets the objects of its depth.
const MAX_SOURCE_DEPTH = Math.max(
  1,
  ...readdirSync(join(import.meta.dirname, 'src'), { recursive: true })
    .map(String)
    .filter((path) => path.endsWith('.ts'))
    .map((path) => path.split(/[\\/]/).length - 1),
);
// Account module files that imported feature modules before the module split (paths after the move).
// Removing entries is follow-up work; adding one is a boundary change that needs a plan decision.
const ACCOUNT_TO_FEATURE_BASELINE = [
  'src/profiles/application/profiles.service.ts',
  'src/profiles/composition/profiles.providers.ts',
  'src/profiles/config/profile.env.ts',
  'src/profiles/current-user/current-user-view.module.ts',
  'src/profiles/current-user/current-user-view.service.ts',
  'src/profiles/current-user/current-user.service.ts',
  'src/profiles/current-user/user-update-owner.ts',
  'src/profiles/details/profile-detail-tombstone.policy.ts',
  'src/profiles/details/profile-detail.query.spec.ts',
  'src/profiles/details/profile-detail.query.ts',
  'src/profiles/identity/academic/current-registration-lock.policy.ts',
  'src/profiles/identity/academic/update-academic-identity.command.ts',
  'src/profiles/identity/display/display-identity-edit.policy.ts',
  'src/profiles/identity/display/display-identity-nickname-policy.service.ts',
  'src/profiles/identity/display/display-identity.module.ts',
  'src/profiles/identity/display/update-display-identity.command.ts',
  'src/profiles/mappers/public-profile.presenter.ts',
  'src/profiles/profiles.module.ts',
  'src/profiles/targets/public-profile-target.materializer.ts',
  'src/profiles/targets/public-profile-target.types.ts',
  'src/profiles/targets/public-profile-viewer-context.query.ts',
];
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
const AUTH_ACCESS_PORT = String.raw`(?:auth\.module(?:\.js)?$|access/|application/auth-actor-context)`;
const RETENTION_PARTICIPATION_PORT = String.raw`(?:archive-jobs/archive-job(?:\.types|\.payload|-transition\.policy)|vault/(?:retained-vault\.service|retained-vault-keyring|retention-case\.repository)|retained-identities/retained-identity-hold\.query|crypto/retention-cipher|review-jobs/(?:schedule-chat-identity-link-review-job\.command|retention-review-job\.types)|composition/retention-target-handler\.registry|retention\.module)(?:\.js)?$`;
const RETENTION_CONTRACT = String.raw`(?:catalogue|disposal)/`;
const DELETION_HOLD_SOURCE_PORT = String.raw`ports/account-deletion-hold-source\.port(?:\.js)?$`;
const BOUNDARY_DOC = 'apps/api/README.md 모듈 경계';

// A src/ root file (depth 0) reaches a module with `./`, a deeper file with `depth` times `../`.
const toSourceRoot = (depth) => (depth === 0 ? String.raw`^\./` : String.raw`^(?:\.\./){${depth}}`);
const ban = (depth, target, message, extra = {}) => ({
  regex: `${toSourceRoot(depth)}${target}`,
  message: `${message} (${BOUNDARY_DOC})`,
  ...extra,
});

function authEntry(depth) {
  return ban(
    depth,
    `auth/(?!${AUTH_ACCESS_PORT})`,
    'auth 밖에서는 auth 접근 port(auth.module·access·auth-actor-context)만 import합니다.',
  );
}
function retentionEntry(depth) {
  return [
    ban(
      depth,
      `retention/(?!${RETENTION_PARTICIPATION_PORT})(?!${RETENTION_CONTRACT})`,
      'retention 밖에서는 보존 참여 port(archive job 형식·전이·payload, vault·keyring, 보존 case, hold 조회, cipher, review job 예약, 처리기 registry)와 보존 contract(보존 목록·파기 작업 port)만 import합니다.',
    ),
  ];
}
// Every module may read the retention contract; without the participation port it is the only retention entry.
function retentionContractOnly(depth, message) {
  return ban(depth, `retention/(?!${RETENTION_CONTRACT})`, message);
}
function noModule(depth, module, message) {
  return ban(depth, `${module}/`, message);
}
function noProfileInternals(depth) {
  return ban(
    depth,
    'profiles/(?:details|targets|mappers)/',
    'profiles 밖에서는 profiles 공개 contract만 읽습니다.',
  );
}
// A specifier with more `../` than the depth leaves src/ (test support and the like); it is not a feature.
function noFeatures(depth) {
  return ban(
    depth,
    `(?!(?:${NON_FEATURE_TOPS.join('|')}|\\.\\.)/)[^/]+/`,
    '계정 module은 기능 module을 import하지 않습니다(기준선 파일 목록만 예외).',
  );
}
// Retained payload disclosure stays with retention and the source owner whose payload it retained; the higher
// account modules (members, account-lifecycle) import neither a disclosure file nor a disclose function.
function noRetainedPayloadDisclosure(depth) {
  const message = 'members·account-lifecycle은 보존 payload disclosure를 import하지 않습니다.';
  return [
    ban(depth, String.raw`retention/(?:[^/]+/)*[^/]*disclosure`, message),
    ban(depth, 'retention/', message, { importNamePattern: '^disclose' }),
  ];
}

// Patterns for a file at `depth` under src/ in `top` (a src/ child directory), without the feature ban
// exception of the baseline files.
function boundaryPatterns(top, depth, { allowFeatures = false } = {}) {
  const outsideAccount =
    'members를 통해 읽습니다. 계정 module 밖은 members·공개 port만 import합니다.';
  switch (top) {
    case 'accounts':
      return [
        authEntry(depth),
        noModule(depth, 'profiles', 'accounts는 위 module(profiles)을 import하지 않습니다.'),
        retentionContractOnly(
          depth,
          'accounts는 위 module(retention)에서 보존 contract(보존 목록·파기 작업 port)만 import합니다.',
        ),
        noModule(depth, 'members', 'accounts는 위 module(members)을 import하지 않습니다.'),
        noModule(depth, 'account-lifecycle', 'accounts는 account-lifecycle을 import하지 않습니다.'),
        noFeatures(depth),
      ];
    case 'auth':
      return [
        noModule(depth, 'profiles', 'auth와 profiles는 같은 줄이라 서로 import하지 않습니다.'),
        retentionContractOnly(
          depth,
          'auth는 보존 처리기를 등록하지 않아 retention에서 보존 contract(보존 목록·파기 작업 port)만 import합니다.',
        ),
        noModule(depth, 'members', 'auth는 위 module(members)을 import하지 않습니다.'),
        noModule(depth, 'account-lifecycle', 'auth는 account-lifecycle을 import하지 않습니다.'),
        noFeatures(depth),
      ];
    case 'profiles':
      return [
        authEntry(depth),
        ...retentionEntry(depth),
        noModule(depth, 'members', 'profiles는 위 module(members)을 import하지 않습니다.'),
        noModule(depth, 'account-lifecycle', 'profiles는 account-lifecycle을 import하지 않습니다.'),
        ...(allowFeatures ? [] : [noFeatures(depth)]),
      ];
    case 'retention':
      return [
        authEntry(depth),
        noModule(
          depth,
          'profiles',
          'retention과 profiles는 같은 줄이라 retention은 profiles를 import하지 않습니다.',
        ),
        noModule(depth, 'members', 'retention은 위 module(members)을 import하지 않습니다.'),
        noModule(
          depth,
          'account-lifecycle',
          'retention은 account-lifecycle을 import하지 않습니다.',
        ),
        noFeatures(depth),
      ];
    case 'members':
      return [
        noProfileInternals(depth),
        ...noRetainedPayloadDisclosure(depth),
        noModule(depth, 'account-lifecycle', 'members는 account-lifecycle을 import하지 않습니다.'),
        noFeatures(depth),
      ];
    case 'account-lifecycle':
      return [noProfileInternals(depth), ...noRetainedPayloadDisclosure(depth)];
    default: {
      const patterns = [
        noModule(depth, 'accounts', `계정 정보는 ${outsideAccount}`),
        noModule(depth, 'profiles', `profiles 공개 contract는 ${outsideAccount}`),
        authEntry(depth),
      ];
      patterns.push(
        ...(RETENTION_ARCHIVE_FEATURES.includes(top)
          ? retentionEntry(depth)
          : [
              retentionContractOnly(
                depth,
                '보존 archive에 넘기는 기능만 retention 보존 참여 port를 import합니다. 다른 module은 보존 contract(보존 목록·파기 작업 port)만 import합니다.',
              ),
            ]),
      );
      patterns.push(
        DELETION_HOLD_SOURCE_FEATURES.includes(top)
          ? ban(
              depth,
              `account-lifecycle/(?!${DELETION_HOLD_SOURCE_PORT})`,
              'account-lifecycle 밖에서는 탈퇴 hold 원천 port만 import합니다.',
            )
          : noModule(
              depth,
              'account-lifecycle',
              '탈퇴 hold 원천을 가진 기능만 account-lifecycle hold 원천 port를 import합니다.',
            ),
      );
      return patterns;
    }
  }
}

// Rules every apps/api/src file keeps: no forwardRef workaround; outside auth, no raw password hashing and
// no auth policy exports; spec files do not read implementation source.
function commonRestrictions(top, depth, spec) {
  const paths = [
    {
      name: '@nestjs/common',
      importNames: ['forwardRef'],
      message: 'module 순환을 forwardRef로 우회하지 않습니다. 경계 순서를 고칩니다.',
    },
  ];
  const patterns = [];
  if (top !== 'auth') {
    paths.push({
      name: '@repo/account-contract',
      importNames: AUTH_POLICY_EXPORTS,
      message: 'auth 정책(email·비밀번호·인증 code·로그인 잠금)은 auth 안에서만 씁니다.',
    });
    patterns.push(
      ban(
        depth,
        'auth/credentials/password-hashing/',
        '비밀번호 hash는 auth 안에서만 계산합니다. auth 공개 hash port(AuthPasswordHasher)를 씁니다.',
      ),
      ban(depth, 'auth/', '비밀번호 hash 함수는 auth 밖으로 다시 내보내지 않습니다.', {
        importNamePattern: '^(?:hashPassword|verifyPasswordHash)$',
      }),
    );
  }
  if (spec) {
    const message =
      '제품 unit spec은 구현 source를 읽지 않습니다. Architecture 또는 operations lane에서 artifact 경계를 검증하세요.';
    paths.push({ name: 'node:fs', message }, { name: 'node:fs/promises', message });
  }
  return { paths, patterns };
}

function restrictedImportsRule(top, depth, spec, patterns) {
  const common = commonRestrictions(top, depth, spec);
  return {
    'no-restricted-imports': [
      'error',
      { paths: common.paths, patterns: [...common.patterns, ...patterns] },
    ],
  };
}

const depthGlob = (prefix, depth, name) => `${prefix}${'*/'.repeat(depth - 1)}${name}`;

function boundaryConfigObjects() {
  const objects = [];
  const tops = [
    undefined,
    ...SHARED_MODULES,
    ...ACCOUNT_MODULES,
    ...RETENTION_ARCHIVE_FEATURES,
    ...DELETION_HOLD_SOURCE_FEATURES,
  ].filter((top, index, all) => all.indexOf(top) === index);
  for (const top of tops) {
    for (let depth = 1; depth <= MAX_SOURCE_DEPTH; depth += 1) {
      // `undefined` stands for any src/ child directory: the feature rules, overridden below for the
      // shared, account and assembly-root directories.
      const prefix = top === undefined ? 'src/*/' : `src/${top}/`;
      const patterns = boundaryPatterns(top ?? 'feature', depth);
      for (const spec of [false, true]) {
        objects.push({
          files: [depthGlob(prefix, depth, spec ? '*.spec.ts' : '*.ts')],
          rules: restrictedImportsRule(top ?? 'feature', depth, spec, patterns),
        });
      }
    }
  }
  // Assembly roots: only the common rules.
  const rootTargets = [
    { files: ['src/*.ts'], depth: 0 },
    ...Array.from({ length: MAX_SOURCE_DEPTH }, (_, index) => [
      { files: [depthGlob('src/lifecycle/', index + 1, '*.ts')], depth: index + 1 },
      ...(index >= 1
        ? [{ files: [depthGlob('src/config/composition/', index, '*.ts')], depth: index + 1 }]
        : []),
    ]).flat(),
  ];
  for (const { files, depth } of rootTargets) {
    for (const spec of [false, true]) {
      objects.push({
        files: spec ? files.map((glob) => glob.replace(/\*\.ts$/, '*.spec.ts')) : files,
        rules: restrictedImportsRule('root', depth, spec, []),
      });
    }
  }
  // Baseline account → feature files keep their module rules without the feature ban.
  for (const file of ACCOUNT_TO_FEATURE_BASELINE) {
    const [, top, ...rest] = file.split('/');
    const depth = rest.length;
    objects.push({
      files: [file],
      rules: restrictedImportsRule(
        top,
        depth,
        file.endsWith('.spec.ts'),
        boundaryPatterns(top, depth, { allowFeatures: true }),
      ),
    });
  }
  return objects;
}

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
      'test/integration/support/integration-db.ts',
    ],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
    },
  },

  // Module import boundaries and the spec node:fs ban (last, so these options win for src files).
  ...boundaryConfigObjects(),
]);
