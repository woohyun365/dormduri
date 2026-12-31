import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';

import ts from 'typescript';

// Policy file judgement of the two API apps (apps/api, apps/backoffice-api). A policy file decides from the values it is
// given: it reads no database, is no Nest provider and calls nothing that is or does either. The reason is in the
// decision record docs/architecture/decisions/be.md (BE-policy-files-are-pure).

const POLICY_NAME = /[.-]policy\.ts$/;
const TEST_NAME = /\.(?:spec|test)\.ts$/;
/** Files that read or write by what they are. A policy may take their types, not call them. */
const READING_FILE =
  /[.-](?:repository|service|reader|query|command|evaluator|handler|provider|module|controller)\.js$/;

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

function judgeUse({ specifier, names, typeOnly }: ModuleUse) {
  if (specifier.startsWith('@nestjs/')) return 'Nest를 씁니다';
  if (/(?:^#|\/)platform\/database\//.test(specifier)) return 'DB 연결을 받습니다';
  if (specifier === '@repo/database/sql') return 'SQL을 씁니다';
  if (specifier === '@repo/database/client') {
    if (!typeOnly) return 'Prisma client를 값으로 씁니다';
    if (names.some((name) => name !== 'Prisma')) return 'Prisma client type을 받습니다';
  }
  if (typeOnly) return undefined;
  if (/^@repo\/[a-z-]+-data-access(?:\/|$)/.test(specifier)) return 'DB를 읽는 library를 부릅니다';
  if (READING_FILE.test(specifier)) return 'DB를 읽거나 provider인 파일을 부릅니다';
  return undefined;
}

/** What makes one policy file impure, a line for each. Type-only imports of a record's shape are allowed. */
export function judgePolicyFile(path: string, text: string) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const lines = readModuleUses(file).flatMap((use) => {
    const reason = judgeUse(use);
    return reason ? [`${path} → ${use.specifier}: ${reason}`] : [];
  });
  if (takesTransactionClient(file)) lines.push(`${path}: transaction client를 받습니다`);
  return lines;
}

/** Every policy file under src/ of the app, as paths from src/. */
export function readPolicyFiles(apiRoot: string) {
  const root = join(apiRoot, 'src');
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .map((path) => path.split(sep).join('/'))
    .filter((path) => path.endsWith('.ts') && isPolicyFile(path))
    .sort()
    .map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
}
