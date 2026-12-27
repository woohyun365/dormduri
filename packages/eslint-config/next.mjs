// @ts-check
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier/flat';

import base from './base.mjs';

const blockedCursors = 'not-allowed|no-drop|wait|progress';
const blockedCursorClass = new RegExp(
  String.raw`(?:^|\s)(?:\S*:)?!?cursor-\[?(?:${blockedCursors})\]?!?(?=\s|$)`,
);
const blockedCursorValue = new RegExp(`^(?:${blockedCursors})$`);

/**
 * A blocked or busy control keeps the cursor it has when it is usable (Owner 2026-12-26). This is a rule of its own
 * because the apps set no-restricted-syntax per directory, and a later block replaces the options of an earlier one.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
const noBlockedCursor = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      blockedCursor:
        '막힌 단추와 입력에서 커서 모양을 바꾸지 않습니다. cursor-not-allowed·cursor-wait 없이 disabled나 aria-disabled로 누름만 막으세요. apps/web/src/screens/README.md',
    },
  },
  create(context) {
    return {
      Literal(node) {
        if (typeof node.value === 'string' && blockedCursorClass.test(node.value)) {
          context.report({ node, messageId: 'blockedCursor' });
        }
      },
      TemplateElement(node) {
        if (blockedCursorClass.test(node.value.raw)) {
          context.report({ node, messageId: 'blockedCursor' });
        }
      },
      'Property[key.name="cursor"] > Literal.value'(/** @type {import('estree').Literal} */ node) {
        if (typeof node.value === 'string' && blockedCursorValue.test(node.value)) {
          context.report({ node, messageId: 'blockedCursor' });
        }
      },
    };
  },
};

/** @type {import('eslint').Linter.Config} */
const controlCursor = {
  files: ['src/**/*.{ts,tsx}', '.storybook/**/*.{ts,tsx}'],
  ignores: ['src/**/*.{test,spec}.{ts,tsx}', 'src/**/__tests__/**'],
  plugins: { controls: { rules: { 'no-blocked-cursor': noBlockedCursor } } },
  rules: { 'controls/no-blocked-cursor': 'error' },
};

/** @type {import('eslint').Linter.Config[]} */
const next = [...nextVitals, ...nextTs, ...base, prettier, controlCursor];

export default next;
