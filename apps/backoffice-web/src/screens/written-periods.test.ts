import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// A period the server keeps (how long a sign-in lasts, when a hold is looked at again) is read from the constant the
// server uses, never written into the words of a screen, so the two cannot drift apart.
//
// What this check sees: a number written next to its unit within one piece of text. A number the code works out, or one
// parted from its unit by an expression, is not seen here.

const SRC = path.resolve(__dirname, '..');
const PERIOD = /\d+\s*(?:개월|시간|일|분|년|주|초)(?!\d)/gu;

/** The periods that stay written, each with why no constant of the server stands behind it. */
const WRITTEN: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'screens/measures/RestrictedWithdrawalDialog.tsx': {
    '15분': 'says how long it usually takes; no rule of the server keeps it',
  },
  'screens/product-metrics/ChannelsCard.tsx': {
    '4주': 'names the answer field `stayedAfterFourWeeks`',
  },
  'screens/product-metrics/CohortsCard.tsx': {
    '1주': 'names a column of the table, the first week after sign-up',
  },
  'screens/product-metrics/WeeklyValues.tsx': {
    '4주': 'names the answer field `stayedAfterFourWeeks`',
  },
  'screens/product-metrics/metric-text.ts': {
    '4주': 'names the range `FOUR_WEEKS`',
    '12주': 'names the range `TWELVE_WEEKS`',
  },
  'screens/product-metrics/metric-tiles.ts': {
    '4주': 'names the range `FOUR_WEEKS` and the answer field `stayedAfterFourWeeks`',
    '12주': 'names the range `TWELVE_WEEKS`',
  },
  'ui/format.ts': { '1분': 'the smallest unit a wait is told in' },
};

/** Every piece of text of a source file: strings, the still parts of templates, and the words between tags. */
function pieces(fileName: string, source: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) {
      found.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true));
  return found;
}

function writtenPeriods(fileName: string, source: string): string[] {
  return pieces(fileName, source).flatMap((text) => text.match(PERIOD) ?? []);
}

const files = ['app', 'screens', 'ui']
  .flatMap((folder) =>
    readdirSync(path.join(SRC, folder), { recursive: true, encoding: 'utf8' }).map((file) =>
      path.join(folder, file),
    ),
  )
  .filter((file) => /\.tsx?$/u.test(file) && !/\.(?:test|stories)\.tsx?$|__stories__/u.test(file));

describe('the periods in the words of the screens', () => {
  it('are read from a constant, or stay written for a reason', () => {
    const written = Object.fromEntries(
      files.flatMap((file) => {
        const periods = new Set(writtenPeriods(file, readFileSync(path.join(SRC, file), 'utf8')));
        return periods.size > 0 ? [[file, [...periods].sort()]] : [];
      }),
    );

    expect(written).toEqual(
      Object.fromEntries(
        Object.entries(WRITTEN).map(([file, reasons]) => [file, Object.keys(reasons).sort()]),
      ),
    );
  });

  it.each([
    ['a string', `const hint = '발급 뒤 15분 안에 쓸 수 있습니다.';`, ['15분']],
    ['a template', 'const hint = `${name}은 14일 동안 ${rest}`;', ['14일']],
    ['the words between tags', `const a = <p>{name} 30일 안에 되돌립니다.</p>;`, ['30일']],
    ['a constant in a template', 'const hint = `발급 뒤 ${MINUTES}분 안에`;', []],
    ['a constant between tags', `const a = <p>{DAYS}일 안에 되돌립니다.</p>;`, []],
    ['a comment', `// 15분\nconst a = 1;`, []],
  ])('are seen in %s', (_, source, periods) => {
    expect(writtenPeriods('screen.tsx', source)).toEqual(periods);
  });
});
