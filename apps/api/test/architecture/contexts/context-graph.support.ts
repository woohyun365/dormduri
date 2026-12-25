import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, matchesGlob, relative, resolve, sep } from 'node:path';

import ts from 'typescript';

// Context boundary judgement for apps/api. The rules are in apps/api/README.md (module boundary section) and the values
// in context-manifest.json: layer order, module paths, public entries and the narrower restrictions. This file reads the
// import graph of src/ and test/ and compares it with the manifest. Package imports (@repo/*, npm) stay outside: the Nx
// project graph check owns them.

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

/**
 * Imports, re-exports, literal dynamic imports and import types of one file. The last two list no names, so a name
 * restriction does not see them; layer, public entry and path rules do.
 */
export function readImports(path: string, text: string) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  const imports: Array<{ specifier: string; names: string[] }> = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
        imports.push({ specifier: node.moduleSpecifier.text, names: importedNames(node) });
      }
      return;
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [argument] = node.arguments;
      if (argument !== undefined && ts.isStringLiteralLike(argument)) {
        imports.push({ specifier: argument.text, names: [] });
      }
    }
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      imports.push({ specifier: node.argument.literal.text, names: [] });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return imports;
}

export function readManifest(apiRoot: string) {
  return JSON.parse(
    readFileSync(join(apiRoot, 'context-manifest.json'), 'utf8'),
  ) as ContextManifest;
}

/** The package.json imports the manifest stands for: one key per module, the source for tools and dist for a run. */
export function packageImports(manifest: ContextManifest) {
  if (!manifest.specifierRule) return undefined;
  return Object.fromEntries(
    manifest.contexts.flatMap((context) =>
      Object.entries(context.modules).map(([name, directory]) => [
        `#${context.name}/${name}/*.js`,
        {
          'dormduri-source': `./src/${directory}/*.ts`,
          default: `./dist/${directory}/*.js`,
        },
      ]),
    ),
  );
}

function resolveSpecifier(
  apiRoot: string,
  manifest: ContextManifest,
  source: string,
  specifier: string,
) {
  let path: string;
  if (specifier.startsWith('#')) {
    const [contextName, moduleName, ...rest] = specifier.slice(1).split('/');
    const directory = manifest.contexts.find((context) => context.name === contextName)?.modules[
      moduleName ?? ''
    ];
    if (directory === undefined) return undefined;
    path = join(apiRoot, 'src', directory, ...rest);
  } else {
    path = resolve(apiRoot, dirname(source), specifier);
  }
  const candidate = [path.replace(/\.js$/, '.ts'), path].find((file) => existsSync(file));
  return candidate === undefined ? undefined : toPosix(relative(apiRoot, candidate));
}

const toPosix = (path: string) => path.split(sep).join('/');

/** Every .ts file under src/ and test/ with the imports that stay inside the app, as paths from the app root. */
export function readContextGraph(apiRoot: string, manifest: ContextManifest) {
  const files = ['src', 'test'].flatMap((root) =>
    readdirSync(join(apiRoot, root), { recursive: true, encoding: 'utf8' })
      .filter((path) => path.endsWith('.ts'))
      .map((path) => `${root}/${toPosix(path)}`),
  );
  const edges: ImportEdge[] = [];
  const unresolved: string[] = [];
  for (const source of files) {
    for (const { specifier, names } of readImports(
      source,
      readFileSync(join(apiRoot, source), 'utf8'),
    )) {
      if (!specifier.startsWith('.') && !specifier.startsWith('#')) continue;
      const target = resolveSpecifier(apiRoot, manifest, source, specifier);
      if (target === undefined) unresolved.push(`${source} -> ${specifier}`);
      else edges.push({ source, target, names });
    }
  }
  return { files, edges, unresolved };
}

/** Reads the manifest globs, which start with a module name, against real paths under src/. */
function createMatcher(manifest: ContextManifest) {
  const directories = Object.assign(
    {},
    ...manifest.contexts.map((context) => context.modules),
  ) as Record<string, string>;
  const toPathGlob = (glob: string) => {
    const [head = '', ...rest] = glob.split('/');
    return [directories[head] ?? head, ...rest].join('/');
  };
  const cache = new Map<string, boolean>();
  return (path: string, globs: readonly string[]) =>
    globs.some((glob) => {
      const key = `${glob}\n${path}`;
      const known = cache.get(key);
      if (known !== undefined) return known;
      const matched = matchesGlob(path, toPathGlob(glob));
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

export const BASELINE_FILE = 'context-graph.baseline.json';
export const BASELINE_COMMAND = 'pnpm --dir apps/api context:baseline';

export function readBaseline(apiRoot: string) {
  return JSON.parse(readFileSync(join(apiRoot, BASELINE_FILE), 'utf8')) as ContextBaseline;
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
