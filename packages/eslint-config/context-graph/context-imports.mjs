// @ts-check
import { relative, sep } from 'node:path';

import { judgeFileImports, readBaseline, readManifest } from './context-graph.ts';

/**
 * The graph test of an app judges the whole app; this rule shows its findings on the import while a file is edited.
 *
 * @param {string} appRoot directory with context-manifest.json
 * @param {string} guide where the README of the app explains the rules
 * @returns {import('eslint').Linter.Config}
 */
export default function contextImports(appRoot, guide) {
  const manifest = readManifest(appRoot);
  const baseline = readBaseline(appRoot);
  /** @type {import('eslint').Rule.RuleModule} */
  const rule = {
    meta: {
      type: 'problem',
      schema: [],
      messages: { finding: `{{message}} (${guide})` },
    },
    create: (context) => ({
      Program() {
        const { sourceCode } = context;
        const source = relative(appRoot, context.filename).split(sep).join('/');
        for (const { start, end, message } of judgeFileImports(
          appRoot,
          manifest,
          baseline,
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
  return {
    files: ['src/**/*.ts', 'test/**/*.ts'],
    plugins: { api: { rules: { 'context-imports': rule } } },
    rules: { 'api/context-imports': 'error' },
  };
}
