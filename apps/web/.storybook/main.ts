import babel from '@rolldown/plugin-babel';
import type { StorybookConfig } from '@storybook/nextjs-vite';
import { reactCompilerPreset } from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
// Storybook's main.ts loader maps a '.js' relative import to the '.ts' file. Without an extension it reads '.config' as
// the extension and the import does not resolve.
import { reactCompilerViteOptions } from '../react-compiler.config.js';

// The framework's SWC transform writes import attributes in the old form (`assert { type: 'json' }`,
// vite-plugin-storybook-nextjs sets emitAssertForImportAttributes). The dev server hands each module to the browser
// as it is, and current browsers parse only `with`, so a story that reaches a JSON import (the legal seed source)
// does not load. The build bundles the JSON and never ships the import, so this runs in the dev server only.
const importAttributesWith: Plugin = {
  name: 'dormduri-import-attributes-with',
  apply: 'serve',
  enforce: 'post',
  transform(code) {
    if (!code.includes('assert')) return null;
    const next = code.replace(/(\bfrom\s*(["'])[^"'\n]+\2\s*)assert(\s*\{)/g, '$1with$3');
    return next === code ? null : { code: next, map: null };
  },
};

const config: StorybookConfig = {
  framework: {
    name: '@storybook/nextjs-vite',
    options: {},
  },
  stories: [
    '../src/auth/**/*.stories.@(ts|tsx)',
    '../src/observability/**/*.stories.@(ts|tsx)',
    '../src/main/tabs/home/**/*.stories.@(ts|tsx)',
    '../src/main/tabs/chat/**/*.stories.@(ts|tsx)',
    '../src/main/tabs/matching/**/*.stories.@(ts|tsx)',
    '../src/main/tabs/roommate-list/**/*.stories.@(ts|tsx)',
    '../src/screens/**/*.stories.@(ts|tsx)',
    '../src/styles/tokens/**/*.stories.@(ts|tsx)',
    // Foundations docs pages (MDX with doc blocks) beside the token samples. Storybook 10 indexes
    // MDX docs as *.mdx; a *.stories.mdx file fails the build.
    '../src/styles/tokens/**/*.mdx',
  ],
  addons: ['@storybook/addon-docs'],
  staticDirs: [],
  // @storybook/nextjs-vite reads next.config.ts but does not apply its reactCompiler option, so stories add the same
  // compiler options and file scope (react-compiler.config.ts) as a Vite plugin and render the code the Next.js browser
  // build produces. The plugin goes first: both it and the framework SWC transform are `enforce: 'pre'`, and the
  // compiler has to see the source JSX (as in the Next.js build) to recognize components that call no Hook.
  viteFinal: (viteConfig) => ({
    ...viteConfig,
    plugins: [
      babel({ presets: [reactCompilerPreset(reactCompilerViteOptions)] }),
      ...(viteConfig.plugins ?? []),
      importAttributesWith,
    ],
  }),
};

export default config;
