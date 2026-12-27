import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, matchesGlob, posix, sep } from 'node:path';

import ts from 'typescript';

// Context boundary judgement of the two API apps (apps/api, apps/backoffice-api). The rules are in the README of each app
// and the values in its context-manifest.json: layer order, module paths, public entries and the narrower restrictions.
// This file reads the import graph of src/ and test/ and compares it with the manifest. Package imports (@repo/*, npm)
// stay outside: the Nx project graph check owns them.

export interface ContextDefinition {
  name: string;
  /** Module name to its directory under src/. */
  modules: Record<string, string>;
  /** Files other contexts may import. Globs start with a module name, not with its directory. */
  public: string[];
}

export interface ContextRestriction {
  id: string;
  /** Importing files. Globs start with a module name, like public. */
  from?: string[];
  /** Every module of this context imports, one added later included. Use it instead of from. */
  fromContext?: string;
  /** Files taken out of from. */
  except?: string[];
  /** Files that must not be imported. */
  to?: string[];
  /** Every module of this context is a target, one added later included. Use it with allow instead of to. */
  toContext?: string;
  /** Files taken out of to. */
  allow?: string[];
  /** Restrict only these imported names; a trailing * matches the rest. import * and export * bring every name. */
  names?: string[];
  /** The target is gone and must not come back. Without this mark a target that names nothing is a stale entry. */
  absent?: boolean;
  message: string;
}

export interface ContextManifest {
  /** Lowest layer first. The app layer (compositionRoots) and the entry files sit above the last context. */
  contexts: ContextDefinition[];
  entryFiles: string[];
  compositionRoots: string[];
  restrictions: ContextRestriction[];
  /** Code every test folder shares. Its files import each other with relative paths, the others through the key. */
  testSupport?: { key: string; roots: string[] };
  /** True once imports between contexts use the # specifier. */
  specifierRule: boolean;
}

export interface ContextBaseline {
  /** Imports of a higher layer. */
  upward: string[];
  /** Imports of another context's file that is not a public entry. */
  nonPublic: string[];
}

export interface ImportEdge {
  source: string;
  target: string;
  names: string[];
}

export interface ContextFindings extends ContextBaseline {
  /** src files that belong to no entry file, composition root or context. */
  unowned: string[];
  restricted: string[];
}

const EVERY_NAME = '*';

const isNamed = (names: readonly string[], patterns: readonly string[]) =>
  names.some((name) => patterns.some((pattern) => matchesGlob(name, pattern)));

function importedNames(node: ts.ImportDeclaration | ts.ExportDeclaration): string[] {
  if (ts.isExportDeclaration(node)) {
    if (node.exportClause === undefined || ts.isNamespaceExport(node.exportClause)) {
      return [EVERY_NAME];
    }
    return node.exportClause.elements.map((element) => (element.propertyName ?? element.name).text);
  }
  const clause = node.importClause;
  if (clause === undefined) return [];
  const names = clause.name === undefined ? [] : ['default'];
  if (clause.namedBindings === undefined) return names;
  if (ts.isNamespaceImport(clause.namedBindings)) return [...names, EVERY_NAME];
  return [
    ...names,
    ...clause.namedBindings.elements.map((element) => (element.propertyName ?? element.name).text),
  ];
}

/** The vi functions whose first argument is a module specifier. */
const MODULE_MOCKS = new Set([
  'mock',
  'doMock',
  'unmock',
  'doUnmock',
  'importActual',
  'importMock',
]);

const isModuleMock = (expression: ts.Expression) =>
  ts.isPropertyAccessExpression(expression) &&
  ts.isIdentifier(expression.expression) &&
  expression.expression.text === 'vi' &&
  MODULE_MOCKS.has(expression.name.text);

export interface SpecifierUse {
  specifier: string;
  names: string[];
  /**
   * An import, the argument of vi.mock and its siblings, or a text that looks like a specifier (a path handed to
   * import() through a variable). Only the first is an import; the way it is written holds for all three.
   */
  kind: 'import' | 'mock' | 'text';
  /** Offsets of the string literal, quotes included. */
  start: number;
  end: number;
}

/** A relative or # path of a module. A text of this form that names no app file is something else and stays as it is. */
const SPECIFIER_TEXT = /^(?:\.{1,2}\/|#[a-z]).*\.js$/;

/** Every literal module specifier of one file with its place in the text, in text order. */
export function readSpecifiers(path: string, text: string) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  const uses = new Map<number, SpecifierUse>();
  const add = (
    literal: ts.StringLiteralLike,
    names: string[],
    kind: SpecifierUse['kind'] = 'import',
  ) => {
    const start = literal.getStart(file);
    // The call around a literal is read first, so the text of an import or mock is not taken twice.
    if (uses.has(start)) return;
    uses.set(start, { specifier: literal.text, names, kind, start, end: literal.end });
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
        add(node.moduleSpecifier, importedNames(node));
      }
      return;
    }
    if (ts.isCallExpression(node)) {
      const [argument] = node.arguments;
      if (argument !== undefined && ts.isStringLiteralLike(argument)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) add(argument, []);
        else if (isModuleMock(node.expression)) add(argument, [], 'mock');
      }
    }
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      add(node.argument.literal, []);
    }
    if (ts.isStringLiteralLike(node) && SPECIFIER_TEXT.test(node.text)) add(node, [], 'text');
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...uses.values()].sort((a, b) => a.start - b.start);
}

/**
 * Imports, re-exports, literal dynamic imports and import types of one file. The last two list no names, so a name
 * restriction does not see them; layer, public entry and path rules do.
 */
export function readImports(path: string, text: string) {
  return readSpecifiers(path, text).flatMap(({ specifier, names, kind }) =>
    kind === 'import' ? [{ specifier, names }] : [],
  );
}

export function readManifest(apiRoot: string) {
  return JSON.parse(
    readFileSync(join(apiRoot, 'context-manifest.json'), 'utf8'),
  ) as ContextManifest;
}

/** The context has its own directory under src/ and holds every module there under the module name. */
const isGathered = ({ name, modules }: ContextDefinition) =>
  Object.entries(modules).every(
    ([module, directory]) => directory === (module === name ? name : `${name}/${module}`),
  );

/**
 * The package.json imports the manifest stands for: one key per context that has its own directory, one per module of the
 * others, the source for tools and dist for a run.
 */
export function packageImports(
  manifest: ContextManifest,
): Record<string, Record<string, string>> | undefined {
  if (!manifest.specifierRule) return undefined;
  const imports: Record<string, Record<string, string>> = {};
  for (const context of manifest.contexts) {
    const directories = isGathered(context)
      ? [[context.name, context.name] as const]
      : Object.entries(context.modules);
    for (const [name, directory] of directories) {
      imports[`${specifierPrefix(context.name, name)}*.js`] = {
        'dormduri-source': `./src/${directory}/*.ts`,
        default: `./dist/${directory}/*.js`,
      };
    }
  }
  // Test support has no built file, so this key resolves for the tools only.
  if (manifest.testSupport !== undefined) {
    imports[`${manifest.testSupport.key}*.js`] = { 'dormduri-source': './test/*.ts' };
  }
  return imports;
}

/**
 * The key names the module, not its directory, so a move of the directory leaves the imports as they are. A module named
 * after its context holds the files directly under the context directory and adds no segment.
 */
const specifierPrefix = (context: string, module: string) =>
  context === module ? `#${context}/` : `#${context}/${module}/`;

const isTestSupport = ({ testSupport }: ContextManifest, file: string) =>
  testSupport?.roots.some((root) => file.startsWith(root)) ?? false;

/**
 * The specifier an import of the target takes in the source file, both as paths from the app root: # between contexts,
 * from the app layer and test files into a context, and from test files to test support; undefined where it stays
 * relative. The app layer has no key, so an import of an app file stays relative.
 */
export function contextSpecifier(manifest: ContextManifest, source: string, target: string) {
  const js = (path: string) => path.replace(/\.ts$/, '.js');
  if (manifest.testSupport !== undefined && isTestSupport(manifest, target)) {
    if (isTestSupport(manifest, source)) return undefined;
    return `${manifest.testSupport.key}${js(target.slice(5))}`;
  }
  const owner = ownerOf(manifest, target);
  if (owner === undefined || owner.context === ownerOf(manifest, source)?.context) return undefined;
  const path = js(target.slice(`src/${owner.directory}/`.length));
  return `${specifierPrefix(owner.context, owner.module)}${path}`;
}

/** The context module a file belongs to; undefined for the app layer, entry files and test files. */
function ownerOf(manifest: ContextManifest, file: string) {
  if (!file.startsWith('src/')) return undefined;
  const path = file.slice(4);
  const isAppLayer = [...manifest.entryFiles, ...manifest.compositionRoots].some((glob) =>
    createMatcher(manifest)(path, [glob]),
  );
  return isAppLayer ? undefined : moduleOf(manifest, path);
}

/**
 * The module whose directory holds a path under src/. The deepest directory wins: platform/health/ is the module health,
 * not a part of the module platform around it, wherever the manifest lists the two.
 */
function moduleOf(manifest: ContextManifest, path: string) {
  let found: { context: string; module: string; directory: string } | undefined;
  for (const context of manifest.contexts) {
    for (const [module, directory] of Object.entries(context.modules)) {
      if (!path.startsWith(`${directory}/`)) continue;
      if (found !== undefined && found.directory.length > directory.length) continue;
      found = { context: context.name, module, directory };
    }
  }
  return found;
}

/** Specifiers of one file that are not written the way contextSpecifier says, with the text they should have. */
export function misplacedSpecifiers(
  apiRoot: string,
  manifest: ContextManifest,
  source: string,
  text: string,
) {
  return readSpecifiers(source, text).flatMap((use) => {
    if (!use.specifier.startsWith('.') && !use.specifier.startsWith('#')) return [];
    const target = resolveSpecifier(apiRoot, manifest, source, use.specifier);
    if (target === undefined) return [];
    const path = posix.relative(posix.dirname(source), target).replace(/\.ts$/, '.js');
    const expected =
      contextSpecifier(manifest, source, target) ??
      (use.specifier.startsWith('.') ? use.specifier : path.startsWith('.') ? path : `./${path}`);
    return expected === use.specifier ? [] : [{ ...use, expected }];
  });
}

/** The path from the app root a relative or `#` specifier names, as written; undefined for a package import. */
export function specifierPath(manifest: ContextManifest, source: string, specifier: string) {
  if (specifier.startsWith('.')) return posix.join(posix.dirname(source), specifier);
  if (!specifier.startsWith('#')) return undefined;
  const testKey = manifest.testSupport?.key;
  if (testKey !== undefined && specifier.startsWith(testKey)) {
    return posix.join('test', specifier.slice(testKey.length));
  }
  const [contextName = '', ...rest] = specifier.slice(1).split('/');
  const modules = manifest.contexts.find((context) => context.name === contextName)?.modules;
  const named = modules?.[rest[0] ?? ''];
  const directory = named ?? modules?.[contextName];
  if (directory === undefined) return undefined;
  return posix.join('src', directory, ...(named === undefined ? rest : rest.slice(1)));
}

/**
 * Files no # specifier can name: under the folder of a module named after its context, a directory named like another
 * module of that context that is kept elsewhere takes the specifier of that module.
 */
export function unnameableFiles(manifest: ContextManifest, files: readonly string[]) {
  return files.filter((file) => {
    const specifier = contextSpecifier(manifest, 'test/any.ts', file);
    if (specifier === undefined) return false;
    return specifierPath(manifest, 'test/any.ts', specifier) !== file.replace(/\.ts$/, '.js');
  });
}

/** The app files the imports of one text name, `vi.mock` left out. A boundary test judges these instead of the spelling. */
export function importedPaths(manifest: ContextManifest, source: string, text: string) {
  return readImports(source, text).flatMap(
    ({ specifier }) => specifierPath(manifest, source, specifier) ?? [],
  );
}

export function resolveSpecifier(
  apiRoot: string,
  manifest: ContextManifest,
  source: string,
  specifier: string,
) {
  const path = specifierPath(manifest, source, specifier);
  if (path === undefined) return undefined;
  return [path.replace(/\.js$/, '.ts'), path].find((file) => existsSync(join(apiRoot, file)));
}

const toPosix = (path: string) => path.split(sep).join('/');

/**
 * Every .ts file under src/ and test/ with the imports that stay inside the app, as paths from the app root. A `vi.mock`
 * is no edge, but one that names no file is unresolved like an import: it would leave the real module in place. A text that
 * looks like a specifier is neither.
 */
export function readContextGraph(apiRoot: string, manifest: ContextManifest) {
  const files = ['src', 'test'].flatMap((root) =>
    readdirSync(join(apiRoot, root), { recursive: true, encoding: 'utf8' })
      .filter((path) => path.endsWith('.ts'))
      .map((path) => `${root}/${toPosix(path)}`),
  );
  const edges: ImportEdge[] = [];
  const unresolved: string[] = [];
  for (const source of files) {
    for (const { specifier, names, kind } of readSpecifiers(
      source,
      readFileSync(join(apiRoot, source), 'utf8'),
    )) {
      if (kind === 'text') continue;
      if (!specifier.startsWith('.') && !specifier.startsWith('#')) continue;
      const target = resolveSpecifier(apiRoot, manifest, source, specifier);
      if (target === undefined) unresolved.push(`${source} -> ${specifier}`);
      else if (kind === 'import') edges.push({ source, target, names });
    }
  }
  return { files, edges, unresolved };
}

/**
 * Reads the manifest globs, which start with a module name, against real paths under src/. Such a glob covers the files of
 * that module only, so platform/** leaves out the modules that have their directory under platform/.
 */
function createMatcher(manifest: ContextManifest) {
  const directories = Object.assign(
    {},
    ...manifest.contexts.map((context) => context.modules),
  ) as Record<string, string>;
  const matchesModuleGlob = (path: string, glob: string) => {
    const [head = '', ...rest] = glob.split('/');
    const directory = directories[head];
    if (directory === undefined) return matchesGlob(path, glob);
    return (
      matchesGlob(path, [directory, ...rest].join('/')) && moduleOf(manifest, path)?.module === head
    );
  };
  const cache = new Map<string, boolean>();
  return (path: string, globs: readonly string[]) =>
    globs.some((glob) => {
      const key = `${glob}\n${path}`;
      const known = cache.get(key);
      if (known !== undefined) return known;
      const matched = matchesModuleGlob(path, glob);
      cache.set(key, matched);
      return matched;
    });
}

/** Judges the src/ files and the imports between them. Test files only have to resolve. */
export function judgeContextGraph(
  manifest: ContextManifest,
  graph: { files: readonly string[]; edges: readonly ImportEdge[] },
): ContextFindings {
  const matches = createMatcher(manifest);
  const contextIndex = (path: string) =>
    manifest.contexts.findIndex((context) =>
      Object.values(context.modules).some((directory) => path.startsWith(`${directory}/`)),
    );
  const contextOf = (path: string) => manifest.contexts[contextIndex(path)]?.name;
  const appLayer = manifest.contexts.length;
  const layers = new Map<string, number | undefined>();
  const layerOf = (path: string) => {
    if (!layers.has(path)) {
      const index = contextIndex(path);
      layers.set(
        path,
        manifest.entryFiles.includes(path)
          ? appLayer + 1
          : matches(path, manifest.compositionRoots)
            ? appLayer
            : index === -1
              ? undefined
              : index,
      );
    }
    return layers.get(path);
  };
  const fromSource = (path: string) => (path.startsWith('src/') ? path.slice(4) : undefined);

  const unowned = graph.files.flatMap((file) => {
    const path = fromSource(file);
    return path !== undefined && layerOf(path) === undefined ? [path] : [];
  });
  const upward = new Set<string>();
  const nonPublic = new Set<string>();
  const restricted = new Set<string>();
  for (const edge of graph.edges) {
    const source = fromSource(edge.source);
    const target = fromSource(edge.target);
    if (source === undefined || target === undefined) continue;
    const line = `${source} -> ${target}`;
    const sourceLayer = layerOf(source);
    const targetLayer = layerOf(target);
    if (sourceLayer !== undefined && targetLayer !== undefined && sourceLayer !== targetLayer) {
      if (targetLayer > sourceLayer) upward.add(line);
      else if (sourceLayer < appLayer && !matches(target, manifest.contexts[targetLayer]!.public)) {
        nonPublic.add(line);
      }
    }
    for (const rule of manifest.restrictions) {
      const applies =
        rule.fromContext === undefined
          ? matches(source, rule.from ?? [])
          : contextOf(source) === rule.fromContext;
      if (!applies || matches(source, rule.except ?? [])) continue;
      const reaches =
        rule.toContext === undefined
          ? matches(target, rule.to ?? [])
          : contextOf(target) === rule.toContext;
      if (!reaches || matches(target, rule.allow ?? [])) continue;
      if (rule.names && !edge.names.includes(EVERY_NAME) && !isNamed(edge.names, rule.names))
        continue;
      restricted.add(`${line} (${rule.id}: ${rule.message})`);
    }
  }
  const sorted = (lines: Iterable<string>) => [...lines].sort();
  return {
    unowned: sorted(unowned),
    upward: sorted(upward),
    nonPublic: sorted(nonPublic),
    restricted: sorted(restricted),
  };
}

/** Public entries that do not start with a module of their context. A module move would leave them on the old path. */
export function misplacedPublicEntries(manifest: ContextManifest) {
  return manifest.contexts.flatMap((context) =>
    context.public.filter((glob) => !Object.hasOwn(context.modules, glob.split('/')[0] ?? '')),
  );
}

/**
 * Manifest entries that name nothing: a path or glob without a file, a restricted name nobody imports from the target.
 * Such an entry would keep passing while it guards nothing. A restriction marked absent is the other way round. A
 * restriction on a context the manifest does not have guards nothing either.
 */
export function staleManifestEntries(
  manifest: ContextManifest,
  graph: { files: readonly string[]; edges: readonly ImportEdge[] },
) {
  const paths = graph.files.flatMap((file) => (file.startsWith('src/') ? [file.slice(4)] : []));
  const matches = createMatcher(manifest);
  const globs = [
    ...manifest.contexts.flatMap((context) => [
      ...Object.keys(context.modules).map((name) => `${name}/**`),
      ...context.public,
    ]),
    ...manifest.entryFiles,
    ...manifest.compositionRoots,
    ...manifest.restrictions.flatMap((rule) => [
      ...(rule.from ?? []),
      ...(rule.except ?? []),
      ...(rule.allow ?? []),
      ...(rule.absent ? [] : (rule.to ?? [])),
    ]),
  ];
  const namesFile = (glob: string) => paths.some((path) => matches(path, [glob]));
  const targets = manifest.restrictions.flatMap((rule) => {
    const { id, to = [], names, absent = false } = rule;
    const isImported = (name: string) =>
      graph.edges.some(
        (edge) =>
          edge.target.startsWith('src/') &&
          matches(edge.target.slice(4), to) &&
          isNamed(edge.names, [name]),
      );
    if (names) {
      return names
        .filter((name) => isImported(name) === absent)
        .map((name) => `${id}: ${name}${absent ? ' (absent)' : ''}`);
    }
    return absent ? to.filter(namesFile).map((glob) => `${id}: ${glob} (absent)`) : [];
  });
  const contextNames = new Set(manifest.contexts.map((context) => context.name));
  const unknownContexts = manifest.restrictions.flatMap(({ id, fromContext, toContext }) =>
    [fromContext, toContext].flatMap((name) =>
      name === undefined || contextNames.has(name) ? [] : [`${id}: context ${name}`],
    ),
  );
  return [...new Set(globs.filter((glob) => !namesFile(glob))), ...unknownContexts, ...targets];
}

/** Judges the imports of one file the way the graph test does, with the place of each finding in the text. */
export function judgeFileImports(
  apiRoot: string,
  manifest: ContextManifest,
  baseline: ContextBaseline,
  source: string,
  text: string,
) {
  const misplaced = new Map(
    misplacedSpecifiers(apiRoot, manifest, source, text).map((use) => [use.start, use.expected]),
  );
  return readSpecifiers(source, text).flatMap(({ specifier, names, kind, start, end }) => {
    if (!specifier.startsWith('.') && !specifier.startsWith('#')) return [];
    const target = resolveSpecifier(apiRoot, manifest, source, specifier);
    if (target === undefined) {
      if (kind === 'text') return [];
      return [{ start, end, message: `파일로 풀리지 않습니다: ${specifier}` }];
    }
    const messages: string[] = [];
    const expected = misplaced.get(start);
    if (expected !== undefined) messages.push(`'${expected}'로 적습니다.`);
    if (kind === 'import') {
      const found = judgeContextGraph(manifest, { files: [], edges: [{ source, target, names }] });
      const added = compareWithBaseline(found, baseline).added;
      messages.push(...added, ...found.restricted);
    }
    return messages.map((message) => ({ start, end, message }));
  });
}

export const BASELINE_FILE = 'context-graph.baseline.json';

/** An app without the file has no violation left to list. */
export function readBaseline(apiRoot: string): ContextBaseline {
  const path = join(apiRoot, BASELINE_FILE);
  if (!existsSync(path)) return { upward: [], nonPublic: [] };
  return JSON.parse(readFileSync(path, 'utf8')) as ContextBaseline;
}

/** Splits the difference into new violations and baseline lines whose violation is gone. */
export function compareWithBaseline(findings: ContextBaseline, baseline: ContextBaseline) {
  const kinds = ['upward', 'nonPublic'] as const;
  return {
    added: kinds.flatMap((kind) =>
      findings[kind]
        .filter((line) => !baseline[kind].includes(line))
        .map((line) => `${kind}: ${line}`),
    ),
    fixed: kinds.flatMap((kind) =>
      baseline[kind]
        .filter((line) => !findings[kind].includes(line))
        .map((line) => `${kind}: ${line}`),
    ),
  };
}

/** The baseline after an update: it only loses lines, so a new violation leaves it as it was (undefined). */
export function shrinkBaseline(findings: ContextBaseline, baseline: ContextBaseline) {
  if (compareWithBaseline(findings, baseline).added.length > 0) return undefined;
  return {
    upward: baseline.upward.filter((line) => findings.upward.includes(line)),
    nonPublic: baseline.nonPublic.filter((line) => findings.nonPublic.includes(line)),
  };
}
