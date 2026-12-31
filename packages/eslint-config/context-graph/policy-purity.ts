import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, sep } from 'node:path';

import ts from 'typescript';

// Policy file judgement of the two API apps (apps/api, apps/backoffice-api). A policy file decides from the values it is
// given. Two things are refused: an import of its own that brings in the database or Nest, and a value taken from an app
// file that reads the database or is a Nest provider, whatever that file is named; what that file calls is followed.
// A type taken from an app file is not looked into, so a database client type received that way is left to the review.
// The reason is in the decision record docs/architecture/decisions/be.md (be.arch.pure-policy).

const POLICY_NAME = /(?:^|[/.-])policy\.ts$/;
const TEST_NAME = /\.(?:spec|test)\.ts$/;
/** A path under src/. A `*-policy.service.ts` is a provider that applies a policy, so its name leaves it out. */
export function isPolicyFile(path: string) {
  if (TEST_NAME.test(path)) return false;
  return POLICY_NAME.test(path) || path.split('/').slice(0, -1).includes('policies');
}

interface ModuleUse {
  specifier: string;
  /** Imported names; empty for a whole-module use. */
  names: string[];
  typeOnly: boolean;
}

function readModuleUses(file: ts.SourceFile) {
  const uses: ModuleUse[] = [];
  const add = (node: ts.Node | undefined, names: string[], typeOnly: boolean) => {
    if (node && ts.isStringLiteralLike(node)) uses.push({ specifier: node.text, names, typeOnly });
  };
  /** One entry for the names taken as values and one for those taken as types. */
  const addNamed = (
    node: ts.Expression | undefined,
    elements: readonly (ts.ImportSpecifier | ts.ExportSpecifier)[],
    typeOnly: boolean,
  ) => {
    for (const asType of [false, true]) {
      const names = elements
        .filter((element) => (typeOnly || element.isTypeOnly) === asType)
        .map((element) => (element.propertyName ?? element.name).text);
      if (names.length > 0) add(node, names, asType);
    }
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      if (!clause) add(node.moduleSpecifier, [], false);
      else {
        if (clause.name || (bindings && ts.isNamespaceImport(bindings))) {
          add(node.moduleSpecifier, [], clause.isTypeOnly);
        }
        if (bindings && ts.isNamedImports(bindings)) {
          addNamed(node.moduleSpecifier, bindings.elements, clause.isTypeOnly);
        }
      }
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        addNamed(node.moduleSpecifier, node.exportClause.elements, node.isTypeOnly);
      } else add(node.moduleSpecifier, [], node.isTypeOnly);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node.argument.literal, [], true);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      add(node.arguments[0], [], false);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return uses;
}

/** `Prisma.TransactionClient` as a parameter lets a policy query, even when only its type is imported. */
function takesTransactionClient(file: ts.SourceFile) {
  let found = false;
  const visit = (node: ts.Node) => {
    if (ts.isQualifiedName(node) && node.right.text === 'TransactionClient') found = true;
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

const PROVIDER_NAMES = new Set(['Injectable', 'Inject', 'Module', 'Controller', 'Global', 'Catch']);

/** The text of a file by its path under src/, undefined when there is none. */
export type ReadSource = (path: string) => string | undefined;

/** The path under src/ of an app file named in `source`, undefined for a package. */
function appFile(source: string, specifier: string) {
  const path = specifier.startsWith('#')
    ? specifier.slice(1)
    : specifier.startsWith('.')
      ? posix.join(posix.dirname(source), specifier)
      : undefined;
  return path?.replace(/\.js$/, '.ts');
}

function judgeDatabaseUse(source: string, { specifier, names, typeOnly }: ModuleUse) {
  if (appFile(source, specifier)?.startsWith('platform/database/')) return 'DB 연결을 받습니다';
  if (specifier === '@repo/database/sql') return 'SQL을 씁니다';
  if (specifier === '@repo/database/client') {
    if (!typeOnly) return 'Prisma client를 값으로 씁니다';
    if (names.length === 0 || names.some((name) => name !== 'Prisma'))
      return 'Prisma client type을 받습니다';
  }
  if (/^@repo\/[a-z-]+-data-access(?:\/|$)/.test(specifier)) return 'DB를 읽는 library를 씁니다';
  return undefined;
}

const parse = (path: string, text: string) =>
  ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);

const DATA_KEYWORDS = new Set([
  ts.SyntaxKind.NullKeyword,
  ts.SyntaxKind.TrueKeyword,
  ts.SyntaxKind.FalseKeyword,
]);

/** Constants written out as literals, such as a `where` condition. Taking one from a file that reads calls nothing there. */
function readDataNames(file: ts.SourceFile) {
  const isData = (node: ts.Expression | undefined): boolean => {
    if (!node) return false;
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return isData(node.expression);
    if (ts.isLiteralExpression(node) || DATA_KEYWORDS.has(node.kind)) return true;
    if (ts.isPrefixUnaryExpression(node)) return isData(node.operand);
    if (ts.isArrayLiteralExpression(node)) return node.elements.every(isData);
    return (
      ts.isObjectLiteralExpression(node) &&
      node.properties.every((item) => ts.isPropertyAssignment(item) && isData(item.initializer))
    );
  };
  return new Set(
    file.statements
      .filter(ts.isVariableStatement)
      .flatMap(({ declarationList }) => declarationList.declarations)
      .filter(({ initializer }) => isData(initializer))
      .map(({ name }) => name.getText(file)),
  );
}

/** The first file on the way from `path`, itself included, that reads the database or is a Nest provider. */
function findReader(
  path: string,
  names: readonly string[],
  read: ReadSource,
  seen: Set<string>,
): string | undefined {
  if (seen.has(path)) return undefined;
  const text = read(path);
  if (text === undefined) return undefined;
  const file = parse(path, text);
  const data = readDataNames(file);
  if (names.length > 0 && names.every((name) => data.has(name))) return undefined;
  seen.add(path);
  const uses = readModuleUses(file);
  const reads =
    takesTransactionClient(file) ||
    uses.some(
      (use) =>
        judgeDatabaseUse(path, use) !== undefined ||
        (use.specifier.startsWith('@nestjs/') &&
          use.names.some((name) => PROVIDER_NAMES.has(name))),
    );
  if (reads) return path;
  return findCalledReader(path, uses, read, seen);
}

function findCalledReader(
  source: string,
  uses: readonly ModuleUse[],
  read: ReadSource,
  seen: Set<string>,
) {
  for (const { specifier, names, typeOnly } of uses) {
    const called = typeOnly ? undefined : appFile(source, specifier);
    const reader = called && findReader(called, names, read, seen);
    if (reader) return reader;
  }
  return undefined;
}

/** What makes one policy file impure, a line for each. A called file that throws a Nest exception is allowed. */
export function judgePolicyFile(path: string, text: string, read: ReadSource) {
  const file = parse(path, text);
  const lines = readModuleUses(file).flatMap((use) => {
    let reason = use.specifier.startsWith('@nestjs/')
      ? 'Nest를 씁니다'
      : judgeDatabaseUse(path, use);
    if (!reason) {
      const reader = findCalledReader(path, [use], read, new Set([path]));
      if (reader) reason = `DB를 읽거나 provider인 파일을 부릅니다(${reader})`;
    }
    return reason ? [`${path} → ${use.specifier}: ${reason}`] : [];
  });
  if (takesTransactionClient(file)) lines.push(`${path}: transaction client를 받습니다`);
  return lines;
}

/** The judgement of every policy file under src/ of the app: how many there are and what makes them impure. */
export function judgePolicyFiles(apiRoot: string) {
  const root = join(apiRoot, 'src');
  const files = new Set(
    readdirSync(root, { recursive: true, encoding: 'utf8' }).map((path) =>
      path.split(sep).join('/'),
    ),
  );
  const read: ReadSource = (path) =>
    files.has(path) ? readFileSync(join(root, path), 'utf8') : undefined;
  const policies = [...files].filter((path) => path.endsWith('.ts') && isPolicyFile(path)).sort();
  return {
    count: policies.length,
    lines: policies.flatMap((path) => judgePolicyFile(path, read(path) ?? '', read)),
  };
}
