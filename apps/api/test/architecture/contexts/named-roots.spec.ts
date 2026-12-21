import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Architecture specs walk paths they keep in module constants. A path that moved away would leave its walker with
// nothing to read, so every constant named *Root, *Directory or *Path has to exist.
const apiRoot = process.cwd();
const architectureRoot = join(apiRoot, 'test/architecture');
const PATH_NAME = /(?:Root|Directory|Path)$/;

/** Evaluates process.cwd(), join, resolve, string literals and earlier constants; undefined for anything else. */
function evaluate(node: ts.Node, constants: ReadonlyMap<string, string>): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isIdentifier(node)) return constants.get(node.text);
  if (!ts.isCallExpression(node)) return undefined;
  const callee = node.expression.getText();
  if (callee === 'process.cwd') return apiRoot;
  if (callee !== 'join' && callee !== 'resolve') return undefined;
  const parts = node.arguments.map((argument) => evaluate(argument, constants));
  if (!parts.every((part) => part !== undefined)) return undefined;
  return callee === 'join' ? join(...parts) : resolve(...parts);
}

function namedPaths(file: string, text: string) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const constants = new Map<string, string>();
  const paths: Array<{ label: string; path: string | undefined }> = [];
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (!ts.isIdentifier(name) || initializer === undefined) continue;
      const path = evaluate(initializer, constants);
      if (path !== undefined) constants.set(name.text, path);
      if (PATH_NAME.test(name.text)) paths.push({ label: `${file} ${name.text}`, path });
    }
  }
  return paths;
}

const problems = (paths: ReturnType<typeof namedPaths>) =>
  paths.flatMap(({ label, path }) => {
    if (path === undefined) return [`${label}: 정적으로 읽을 수 없는 경로`];
    return existsSync(path) ? [] : [`${label}: 없는 경로 ${relative(apiRoot, path)}`];
  });

describe('named paths of architecture specs', () => {
  it('point at existing files or directories', () => {
    const paths = readdirSync(architectureRoot, { recursive: true, encoding: 'utf8' })
      .filter((path) => path.endsWith('.ts'))
      .flatMap((path) => namedPaths(path, readFileSync(join(architectureRoot, path), 'utf8')));

    expect(paths).not.toEqual([]);
    expect(
      problems(paths),
      '옮긴 경로로 고치거나, process.cwd()·join·resolve·문자열로 다시 적습니다.',
    ).toEqual([]);
  });

  it('report a missing path and a path that cannot be read statically', () => {
    const text = [
      'const apiRoot = process.cwd();',
      "const sourceRoot = join(apiRoot, 'src');",
      "const goneRoot = join(sourceRoot, 'no-such-module');",
      'const computedPath = locate(sourceRoot);',
      "const label = join(sourceRoot, 'not-a-named-path');",
    ].join('\n');

    expect(problems(namedPaths('sample.spec.ts', text))).toEqual([
      'sample.spec.ts goneRoot: 없는 경로 src/no-such-module',
      'sample.spec.ts computedPath: 정적으로 읽을 수 없는 경로',
    ]);
  });
});
