import { defineConfig, globalIgnores } from 'eslint/config';

import next from '@repo/eslint-config/next';
import playwright from '@repo/eslint-config/playwright';
import vitest from '@repo/eslint-config/vitest';

const sentryImportPath = {
  name: '@sentry/nextjs',
  message: 'Sentry SDK는 observability/sentry owner와 Next instrumentation 경계에서만 사용하세요.',
};

// New screen layer (src/screens). Style values come from the DTCG tokens in src/styles/tokens, so
// string literals may not name the Tailwind default theme, the legacy globals.css theme or raw
// values. Patterns avoid "/" (esquery regex delimiter) and use \x2F for a slash.
const tokensReadme = 'apps/web/src/styles/tokens/README.md';
const screensReadme = 'apps/web/src/screens/README.md';
const classStart = String.raw`(?:^|\s)(?:\S*:)?!?-?`;
const classEnd = String.raw`(?=[\s!\x2F]|$)`;
const tailwindPalettes =
  'slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const colorUtilities =
  'bg|text|border(?:-[xytrblse])?|outline|ring(?:-offset)?|inset-ring|divide|fill|stroke|decoration|accent|caret|shadow|inset-shadow|drop-shadow|text-shadow|placeholder|from|via|to';
const legacyThemeColors =
  'background|foreground|card|popover|primary|secondary|muted|accent|destructive|border|input|ring';
const rawValuePatterns = [
  {
    pattern: String.raw`${classStart}[\w-]+-(?:${tailwindPalettes})-(?:50|[1-9]00|950)${classEnd}|${classStart}[\w-]+-(?:black|white)${classEnd}`,
    message:
      'Tailwind 기본 색 팔레트 대신 색 역할 token(bg-layer-*, text-fg-*, border-stroke-*, bg-brand-*, bg-<상태>-solid·weak)을 쓰세요.',
  },
  {
    pattern: String.raw`${classStart}text-(?:xs|sm|base|lg|xl|[2-9]xl)${classEnd}`,
    message:
      'Tailwind 기본 글자 크기 대신 type scale token(text-caption … text-display-1)을 쓰세요.',
  },
  {
    pattern: String.raw`${classStart}rounded(?:-(?:s|e|t|r|b|l|ss|se|es|ee|tl|tr|br|bl))?(?:-(?:xs|sm|md|lg|xl|[234]xl))?${classEnd}`,
    message:
      'Tailwind 기본 radius 대신 역할 token(rounded-input·control·card·panel·sheet)이나 rounded-full·rounded-none을 쓰세요.',
  },
  {
    pattern: String.raw`${classStart}(?:shadow(?:-(?:2xs|xs|sm|md|lg|xl|2xl|inner))?|inset-shadow-(?:2xs|xs|sm)|drop-shadow(?:-(?:xs|sm|md|lg|xl|2xl))?|text-shadow-(?:2xs|xs|sm|md|lg))${classEnd}`,
    message:
      'Tailwind 기본 shadow 이름은 쓰지 않습니다. 층은 bg-layer-*와 border-stroke-*로 나누고, 그림자 token은 처음 쓰는 화면이 semantic 층에 더합니다.',
  },
  {
    pattern: String.raw`(?:^|\s)\S*-\[|(?:^|\s)(?:\S*:)?!?\[[\w-]+:`,
    message: '임의 값(-[…])과 임의 속성([prop:value]) 대신 token utility를 쓰세요.',
  },
  {
    pattern: String.raw`(?:^|\s)\S*-\(--`,
    message: 'CSS 변수 축약(-(--…)) 대신 token utility를 쓰세요.',
  },
  {
    pattern: String.raw`(?<![\w&])#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![\w-])|(?<![\w-])(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color)\(`,
    message: 'raw 색 값 대신 색 역할 token을 쓰세요.',
  },
  {
    pattern: String.raw`${classStart}(?:${colorUtilities})-(?:${legacyThemeColors})(?:-foreground)?${classEnd}`,
    message:
      '기존 globals.css theme 색(primary·muted·border 등) 대신 새 색 역할 token(bg-layer-*, text-fg-*, border-stroke-*, bg-brand-*)을 쓰세요.',
  },
  {
    pattern: String.raw`${classStart}font-(?:sans|serif|mono)${classEnd}`,
    message: '글꼴은 font-body만 씁니다.',
  },
  {
    pattern: String.raw`${classStart}(?:w|min-w|max-w|inline|min-inline|max-inline|basis|columns)-(?:3xs|2xs|xs|sm|md|lg|xl|[2-7]xl)${classEnd}`,
    message: 'Tailwind 기본 container 폭 대신 container token(max-w-page, max-w-reading)을 쓰세요.',
  },
  {
    pattern: String.raw`${classStart}leading-(?:tight|snug|normal|relaxed|loose)${classEnd}|${classStart}text-[\w-]+\x2F(?:tight|snug|normal|relaxed|loose)(?=[\s!]|$)|${classStart}ease-(?:in-out|in|out)${classEnd}`,
    message:
      '이름 붙은 줄 간격·easing 대신 type scale에 짝지은 줄 간격(text-body 등)과 ease-standard를 쓰세요.',
  },
].map(({ pattern, message }) => ({
  selector: `:matches(Literal[value=/${pattern}/], TemplateElement[value.raw=/${pattern}/])`,
  message: `${message} ${tokensReadme}`,
}));

// eslint-plugin-jsx-a11y 6.10.2 recommended rules (the plugin is registered by eslint-config-next).
const jsxA11yRecommended = {
  // eslint-config-next narrows alt-text to img, and a bare severity would keep that option. Restore
  // the recommended elements and keep next/image checked.
  'jsx-a11y/alt-text': [
    'error',
    { elements: ['img', 'object', 'area', 'input[type="image"]'], img: ['Image'] },
  ],
  'jsx-a11y/anchor-has-content': 'error',
  'jsx-a11y/anchor-is-valid': 'error',
  'jsx-a11y/aria-activedescendant-has-tabindex': 'error',
  'jsx-a11y/aria-props': 'error',
  'jsx-a11y/aria-proptypes': 'error',
  'jsx-a11y/aria-role': 'error',
  'jsx-a11y/aria-unsupported-elements': 'error',
  'jsx-a11y/autocomplete-valid': 'error',
  'jsx-a11y/click-events-have-key-events': 'error',
  'jsx-a11y/heading-has-content': 'error',
  'jsx-a11y/html-has-lang': 'error',
  'jsx-a11y/iframe-has-title': 'error',
  'jsx-a11y/img-redundant-alt': 'error',
  'jsx-a11y/interactive-supports-focus': [
    'error',
    { tabbable: ['button', 'checkbox', 'link', 'searchbox', 'spinbutton', 'switch', 'textbox'] },
  ],
  'jsx-a11y/label-has-associated-control': 'error',
  'jsx-a11y/media-has-caption': 'error',
  'jsx-a11y/mouse-events-have-key-events': 'error',
  'jsx-a11y/no-access-key': 'error',
  'jsx-a11y/no-autofocus': 'error',
  'jsx-a11y/no-distracting-elements': 'error',
  'jsx-a11y/no-interactive-element-to-noninteractive-role': [
    'error',
    { tr: ['none', 'presentation'], canvas: ['img'] },
  ],
  'jsx-a11y/no-noninteractive-element-interactions': [
    'error',
    {
      handlers: [
        'onClick',
        'onError',
        'onLoad',
        'onMouseDown',
        'onMouseUp',
        'onKeyPress',
        'onKeyDown',
        'onKeyUp',
      ],
      alert: ['onKeyUp', 'onKeyDown', 'onKeyPress'],
      body: ['onError', 'onLoad'],
      dialog: ['onKeyUp', 'onKeyDown', 'onKeyPress'],
      iframe: ['onError', 'onLoad'],
      img: ['onError', 'onLoad'],
    },
  ],
  'jsx-a11y/no-noninteractive-element-to-interactive-role': [
    'error',
    {
      ul: ['listbox', 'menu', 'menubar', 'radiogroup', 'tablist', 'tree', 'treegrid'],
      ol: ['listbox', 'menu', 'menubar', 'radiogroup', 'tablist', 'tree', 'treegrid'],
      li: ['menuitem', 'menuitemradio', 'menuitemcheckbox', 'option', 'row', 'tab', 'treeitem'],
      table: ['grid'],
      td: ['gridcell'],
      fieldset: ['radiogroup', 'presentation'],
    },
  ],
  'jsx-a11y/no-noninteractive-tabindex': [
    'error',
    { tags: [], roles: ['tabpanel'], allowExpressionValues: true },
  ],
  'jsx-a11y/no-redundant-roles': 'error',
  'jsx-a11y/no-static-element-interactions': [
    'error',
    {
      allowExpressionValues: true,
      handlers: ['onClick', 'onMouseDown', 'onMouseUp', 'onKeyPress', 'onKeyDown', 'onKeyUp'],
    },
  ],
  'jsx-a11y/role-has-required-aria-props': 'error',
  'jsx-a11y/role-supports-aria-props': 'error',
  'jsx-a11y/scope': 'error',
  'jsx-a11y/tabindex-no-positive': 'error',
};

// Outside a feature, import its public entry (@/screens/<feature>) or @/screens/ui/**.
const screensFeatureEntryPattern = {
  group: ['@/screens/*/**', '!@/screens/ui/**'],
  message: `다른 기능의 내부 파일 대신 공개 entry(@/screens/<기능>)나 @/screens/ui/**를 import하세요. ${screensReadme}`,
};

// Relative imports stay inside the feature root. A file `depth` directories below src/screens
// (depth 1 = feature root) may climb `depth - 1` levels; files at the src/screens root may not
// climb. Files deeper than the last block keep the alias rule only.
const screensDepths = [0, 1, 2, 3, 4, 5, 6];
const screensDepthFiles = (depth) => [`src/screens/${'*/'.repeat(depth)}*.{ts,tsx}`];
const screensRelativePattern = (depth) => ({
  regex: String.raw`^(?:\./)?(?:\.\./){${Math.max(depth, 1)}}`,
  message: `기능 root 밖의 파일은 상대 경로 대신 공개 entry(@/screens/<기능>)나 @/screens/ui/**로 import하세요. ${screensReadme}`,
});
const screensImports = (patterns) => [
  'error',
  { paths: [sentryImportPath], patterns: [screensFeatureEntryPattern, ...patterns] },
];
const screensRelativeDepthBlocks = screensDepths.map((depth) => ({
  files: screensDepthFiles(depth),
  rules: { 'no-restricted-imports': screensImports([screensRelativePattern(depth)]) },
}));

// L2: product files of the screen layer (tests, stories and ui/test-support excluded) import @/ paths
// only inside @/screens/**; the old feature directories (@/legal, @/auth, @/app …) stay outside it.
// Stories and tests read @/legal/test-support, so they keep the options above. These blocks replace
// the options above for product files, so they repeat the Sentry path, the feature entry pattern
// and each depth's relative pattern; the model blocks below still replace them for model/ files.
// The test-support exception is the one directory the zone below keeps product code from importing;
// a new test-support directory changes both lists.
const screensTestSupport = 'src/screens/ui/test-support';
const screensProductIgnores = [
  'src/screens/**/__tests__/**',
  'src/screens/**/*.{test,spec}.{ts,tsx}',
  'src/screens/**/*.stories.{ts,tsx}',
  'src/screens/**/__stories__/**',
  `${screensTestSupport}/**`,
];
const screensAliasMessage = `화면 계층 제품 파일은 @/screens/** 밖의 @/ 경로(옛 기능 디렉터리 @/legal·@/auth·@/app 등)를 import하지 않습니다. 필요한 값은 route가 props로 넘기거나 화면 계층 안에 둡니다. ${screensReadme}`;
const screensAliasPattern = {
  regex: String.raw`^@/(?!screens(?:/|$))`,
  message: screensAliasMessage,
};
// no-restricted-imports reads import and export-from declarations only, so the same rule for a
// dynamic import() is a syntax selector (esquery regex literals take no '/', hence \x2F).
const screensDynamicAliasSyntax = {
  selector: String.raw`ImportExpression[source.value=/^@\x2F(?!screens(?:\x2F|$))/]`,
  message: `${screensAliasMessage} 동적 import()도 같습니다.`,
};
const screensProductBlocks = [
  {
    files: ['src/screens/**/*.{ts,tsx}'],
    ignores: screensProductIgnores,
    rules: { 'no-restricted-imports': screensImports([screensAliasPattern]) },
  },
  ...screensDepths.map((depth) => ({
    files: screensDepthFiles(depth),
    ignores: screensProductIgnores,
    rules: {
      'no-restricted-imports': screensImports([screensRelativePattern(depth), screensAliasPattern]),
    },
  })),
];

// Renderer-neutral model (portable-now): src/screens/*/model/**, tests excluded. The rest of
// src/screens and apps/web/src (BFF, navigation, storage, routes) is web-only, and the old screen
// layer model (src/main/model) is not-worth-sharing and unchecked. Imports are an allowlist (the
// renderer-neutral types of the domain libraries, @repo/<domain>-contract and @repo/<domain>-util, are in it; the
// other library types are not. scripts/ci/lanes/project-graph-boundary.mjs keeps a project with such a name of that type
// and its external runtime dependencies to zod); browser and Node globals, dynamic import(), import('…') types, require()
// and JSX are errors.
// These blocks come after the raw value block and replace its options, so they repeat the Sentry
// path, the feature entry pattern and the raw value patterns. Model depth blocks keep relative
// paths inside model/ down to the last screens depth block. The allowlist rejects bare '.' and
// '..', so directory indexes are imported as './index'; model files are .ts/.tsx (a .js file is
// outside the type-aware project and fails to parse). Limits: globals outside the list
// (matchMedia …), DOM references in type positions (HTMLElement, typeof window), paths built from
// strings, a `..` in the middle of a relative path, files deeper than the last depth block
// (allowlist only), import.meta, /// <reference> directives, aliased require and require.resolve.
const modelRoot = 'src/screens/*/model';
const modelTestIgnores = ['src/screens/**/__tests__/**', 'src/screens/**/*.{test,spec}.{ts,tsx}'];
const modelAllowlist = `같은 model/ 안 상대 경로, 공용 순수 module src/screens/ui/model/로 가는 상대 경로, @repo/shared/**, renderer 중립 type의 domain library(@repo/<domain>-contract·@repo/<domain>-util), zod만 import합니다. ${screensReadme}`;
const modelAllowlistPattern = {
  regex: String.raw`^(?!\.{1,2}/|@repo/shared/|@repo/[a-z][a-z0-9-]*-(?:contract|util)$|zod$)`,
  message: `model/은 Next.js·React·React Native·Expo·Node builtin·@/ Web alias·그 밖 package를 import하지 않고 ${modelAllowlist}`,
};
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
const modelSyntax = [
  ['ImportExpression', '동적 import()'],
  ['TSImportType', "import('…') type 표현"],
  ["CallExpression[callee.name='require']", 'require()'],
  ['JSXElement', 'JSX'],
  ['JSXFragment', 'JSX'],
].map(([selector, name]) => ({
  selector,
  message: `model/에서 쓰지 않는 문법입니다(${name}). 화면 표현은 model 밖 component가 맡고 model은 ${modelAllowlist}`,
}));

function modelImports(patterns) {
  return [
    'error',
    {
      paths: [sentryImportPath],
      patterns: [screensFeatureEntryPattern, modelAllowlistPattern, ...patterns],
    },
  ];
}

const screensModelBlocks = [
  {
    files: [`${modelRoot}/**`],
    ignores: modelTestIgnores,
    rules: {
      'no-restricted-imports': modelImports([]),
      'no-restricted-globals': [
        'error',
        ...rendererGlobals.map((name) => ({
          name,
          message: `model/은 browser·Node 전역을 쓰지 않습니다(${name}). 필요한 값은 model 밖 Web 표현이 인자로 넘깁니다. ${screensReadme}`,
        })),
      ],
      'no-restricted-syntax': ['error', ...rawValuePatterns, ...modelSyntax],
    },
  },
  // A file `depth` directories below model/ may climb `depth` levels. A trailing `..` counts as a
  // level: '../..' from model/sub/ points at the feature root, which exports the React screen. The
  // one way further out is the shared pure modules (D-LU16): exactly `depth + 2` levels up into
  // ui/model/, with no `..` after it; the `@/screens/ui/model` alias stays an error like every `@/`.
  ...[0, 1, 2, 3, 4].map((depth) => ({
    files: [`${modelRoot}/${'*/'.repeat(depth)}*.{ts,tsx}`],
    ignores: modelTestIgnores,
    rules: {
      'no-restricted-imports': modelImports([
        {
          regex: String.raw`^(?:\./)?(?!(?:\.\./){${depth + 2}}ui/model/(?!(?:.*/)?\.\.(?:/|$)))(?:\.\.(?:/|$)){${depth + 1}}`,
          message: `model/ 밖의 파일은 상대 경로로 import하지 않습니다. model은 ${modelAllowlist}`,
        },
      ]),
    },
  })),
];

const eslintConfig = defineConfig([
  ...next,
  ...vitest,
  ...playwright,

  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            'eslint.config.mjs',
            'postcss.config.mjs',
            'vitest.config.ts',
            'src/styles/tokens/build-tokens.mjs',
            'src/legal/test-support/legal-seed-source.mjs',
            // Node test runner contracts of the Web package (ci:test:contracts).
            'test/contracts/*.test.mjs',
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    settings: {
      next: {
        rootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-restricted-imports': ['error', { paths: [sentryImportPath] }],
    },
  },

  {
    files: [
      'src/observability/sentry/**/*.{ts,tsx}',
      'src/instrumentation.ts',
      'src/instrumentation-client.ts',
      'next.config.ts',
    ],
    rules: {
      'no-restricted-imports': 'off',
    },
  },

  // The test-only legal seed path (src/legal/test-support) holds the API seed text for tests, stories and the Playwright
  // fixture, the auth test-support (src/auth/test-support) holds the auth mails as the API renders them for the mail
  // preview stories, and the screen layer test-support (src/screens/ui/test-support) holds test checks. Production code
  // never imports any of them; no other block sets this rule, so the screen layer blocks that redefine
  // no-restricted-imports do not drop it.
  {
    files: ['src/**/*.{ts,tsx,js,mjs}'],
    ignores: [
      'src/**/*.{test,spec}.{ts,tsx}',
      'src/**/__tests__/**',
      'src/**/*.stories.{ts,tsx}',
      'src/**/__stories__/**',
      'src/legal/test-support/**',
      'src/auth/test-support/**',
      `${screensTestSupport}/**`,
      'src/test-setup.ts',
    ],
    rules: {
      'import/no-restricted-paths': [
        'error',
        {
          basePath: import.meta.dirname,
          zones: [
            {
              target: './src',
              from: './src/legal/test-support',
              message:
                'src/legal/test-support는 test·story 전용 seed 원본입니다. 제품 code는 공개 열람 API 응답만 씁니다(apps/web/src/legal/README.md).',
            },
            {
              target: './src',
              from: './src/auth/test-support',
              message:
                'src/auth/test-support는 test·story 전용 메일 렌더 결과입니다. 메일은 API가 렌더해 보내고 제품 code는 읽지 않습니다(apps/web/src/auth/README.md).',
            },
            {
              target: './src',
              from: `./${screensTestSupport}`,
              message: `${screensTestSupport}는 test 전용 확인 함수입니다. 제품 code는 import하지 않습니다(${screensReadme}).`,
            },
          ],
        },
      ],
    },
  },

  {
    files: [
      'src/**/*.{test,spec}.{ts,tsx}',
      'src/**/__tests__/**/*.{ts,tsx}',
      'src/test-setup.ts',
      'test/**/*.{ts,tsx}',
    ],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: './tsconfig.test.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  {
    files: [
      'playwright.config.ts',
      'playwright.storybook.config.ts',
      'e2e/**/*.ts',
      'tests/e2e/**/*.ts',
    ],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: './tsconfig.e2e.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  {
    files: [
      '.storybook/**/*.{ts,tsx}',
      'src/**/*.stories.{ts,tsx}',
      'src/**/__stories__/**/*.{ts,tsx}',
    ],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: './tsconfig.storybook.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  // Screen layer sensors, tests included. Blocks that redefine no-restricted-imports replace the
  // global options, so each one repeats the Sentry path.
  {
    files: ['src/screens/**/*.{ts,tsx}'],
    rules: {
      ...jsxA11yRecommended,
      'no-empty': 'error',
      'no-restricted-imports': screensImports([]),
    },
  },
  ...screensRelativeDepthBlocks,
  ...screensProductBlocks,

  // Raw style values: screens without tests, plus the token sample stories.
  {
    files: ['src/screens/**/*.{ts,tsx}', 'src/styles/tokens/**/*.stories.tsx'],
    ignores: ['src/screens/**/__tests__/**', 'src/screens/**/*.{test,spec}.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', ...rawValuePatterns],
    },
  },
  // L2 for dynamic import(): product files add the selector to the raw value patterns; model files
  // below replace both with their own list, which forbids every dynamic import().
  {
    files: ['src/screens/**/*.{ts,tsx}'],
    ignores: screensProductIgnores,
    rules: {
      'no-restricted-syntax': ['error', ...rawValuePatterns, screensDynamicAliasSyntax],
    },
  },
  ...screensModelBlocks,

  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    '.next/**',
    'out/**',
    'build/**',
    'coverage/**',
    'next-env.d.ts',
    // Test fixtures are dev-only data; exclude from lint
    'src/__fixtures__/**',
    // The Node scripts around the build: one prepares the Next.js standalone output (web Dockerfile), one writes the
    // notice file of the open source packages after the build. They stay outside the type-aware lint (the default
    // project holds at most eight files); prettier and their tests
    // (test/contracts/prepare-next-standalone.test.mjs, test/architecture/open-source-licenses.spec.ts) check them.
    'scripts/**',
    // Playwright runtime artifacts are regenerated locally/CI.
    'playwright-report/**',
    'test-results/**',
    // Storybook static build output is generated locally/CI.
    'storybook-static/**',
  ]),
]);

export default eslintConfig;
