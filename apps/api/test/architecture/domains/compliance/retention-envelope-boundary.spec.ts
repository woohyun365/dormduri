import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { ALL_ENV_KEYS } from '../../../../src/app/config/environment/env-key.registry.js';
import { RETENTION_VAULT_KEY_PURPOSES } from '#compliance/retention/config/retention-keys.js';

import { readManifest, specifierPath } from '../../contexts/context-graph.support.js';

const apiRoot = process.cwd();
const contextManifest = readManifest(apiRoot);
const apiSourceRoot = join(apiRoot, 'src');
const typedSqlRoot = join(apiRoot, '../../packages/database/prisma/sql');
const RETENTION_LIBRARY = '@repo/retention-data-access';
// The library exports that open envelopes or read private keys. The user API image carries them but holds no private
// key; its code calls none of them (data-retention.md DR-R24).
const OPEN_EXPORTS = [
  'openRetentionEnvelope',
  'createRetentionOpenKeyring',
  'parseRetentionOpenKeyEntries',
  'RetentionOpenKeyring',
  'RetentionOpenKeyEntry',
  'RetentionOpenX25519Key',
];

function productionSources() {
  return readdirSync(apiSourceRoot, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
    .map((file) => ({
      path: file.split(sep).join('/'),
      source: readFileSync(join(apiSourceRoot, file), 'utf8'),
    }));
}

function isLibrarySpecifier(specifier: string) {
  return specifier === RETENTION_LIBRARY || specifier.startsWith(`${RETENTION_LIBRARY}/`);
}

function literalText(node: ts.Node | undefined) {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

/**
 * Reads every way a source reaches the retention library: import, import-equals, re-export, dynamic import and
 * require. `imported` lists the named imports; `offenders` lists the uses that could reach an open export.
 */
function libraryUses(source: string) {
  const file = ts.createSourceFile(
    'source.ts',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const imported: string[] = [];
  const offenders: string[] = [];
  const named = (
    elements: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>,
    label: string,
  ) => {
    for (const element of elements) {
      const name = (element.propertyName ?? element.name).text;
      if (label === 'import') imported.push(name);
      if (OPEN_EXPORTS.includes(name)) offenders.push(`${label} ${name}`);
    }
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      const specifier = literalText(node.moduleSpecifier);
      if (specifier && isLibrarySpecifier(specifier)) {
        if (specifier !== RETENTION_LIBRARY) offenders.push('deep import');
        const clause = node.importClause;
        if (clause?.name) offenders.push('default import');
        if (clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
          offenders.push('namespace import');
        }
        if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
          named(clause.namedBindings.elements, 'import');
        }
      }
    } else if (ts.isImportEqualsDeclaration(node)) {
      const reference = node.moduleReference;
      const specifier = ts.isExternalModuleReference(reference)
        ? literalText(reference.expression)
        : undefined;
      if (specifier && isLibrarySpecifier(specifier)) offenders.push('import-equals');
    } else if (ts.isExportDeclaration(node)) {
      const specifier = literalText(node.moduleSpecifier);
      if (specifier && isLibrarySpecifier(specifier)) {
        if (!node.exportClause || ts.isNamespaceExport(node.exportClause)) {
          offenders.push('re-export of every export');
        } else {
          named(node.exportClause.elements, 're-export');
        }
      }
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const loads =
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === 'require');
      const specifier = loads ? literalText(node.arguments[0]) : undefined;
      if (specifier && isLibrarySpecifier(specifier)) offenders.push('dynamic import');
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { imported, offenders };
}

// Retention access log writes, through the Prisma client (dot or bracket access) or SQL in any letter case.
const ACCESS_LOG_WRITES = [
  /\bretentionAccessLog\s*\.\s*(?:create|createMany|createManyAndReturn|update|updateMany|upsert)\b/,
  /\[\s*['"`]retentionAccessLog['"`]\s*\]/,
  /\binsert\s+into\s+(?:"?public"?\s*\.\s*)?"?RetentionAccessLog\b/i,
  /\bupdate\s+(?:"?public"?\s*\.\s*)?"?RetentionAccessLog"?\s+set\b/i,
];
const writesAccessLog = (source: string) => ACCESS_LOG_WRITES.some((write) => write.test(source));

// The typed SQL statements the user API calls, read from the names it imports from the database package.
function typedSqlSources(sources: ReadonlyArray<{ source: string }>) {
  const names = new Set<string>();
  for (const { source } of sources) {
    for (const match of source.matchAll(
      /import\s*\{([^}]*)\}\s*from\s*['"]@repo\/database\/sql['"]/g,
    )) {
      for (const specifier of match[1]!.split(',')) {
        const name = specifier
          .trim()
          .split(/\s+as\s+/)[0]!
          .trim();
        if (name) names.add(name);
      }
    }
  }
  return [...names].flatMap((name) => {
    const path = join(typedSqlRoot, `${name}.sql`);
    return existsSync(path) ? [{ path: `${name}.sql`, source: readFileSync(path, 'utf8') }] : [];
  });
}

function readJson(path: string) {
  return JSON.parse(readFileSync(join(apiRoot, path), 'utf8')) as Record<string, unknown>;
}

// The source files a module loads at run time through relative and `#` imports (type-only imports are erased), with the ones that
// import the retention library. The env manifest check loads the env schema where the library is not built (its build
// needs the generated database client), so the manifest CLI must not reach the library.
function runtimeLibraryImporters(
  entry: string,
  read = (path: string) => readFileSync(join(apiRoot, path), 'utf8'),
) {
  const seen = new Set<string>();
  const importers: string[] = [];
  const visit = (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    const file = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest);
    for (const statement of file.statements) {
      const specifier =
        (ts.isImportDeclaration(statement) && !statement.importClause?.isTypeOnly) ||
        (ts.isExportDeclaration(statement) && !statement.isTypeOnly)
          ? literalText(statement.moduleSpecifier)
          : undefined;
      if (specifier === undefined) continue;
      const target = specifierPath(contextManifest, path, specifier);
      if (isLibrarySpecifier(specifier)) importers.push(path);
      else if (target !== undefined) visit(target.replace(/\.js$/u, '.ts'));
    }
  };
  visit(entry);
  return { files: seen.size, importers };
}

const expectedRetentionKeys = [
  'RETENTION_IDENTITY_HMAC_KEY_BASE64',
  'RETENTION_IDENTITY_HMAC_KEY_VERSION',
  'RETENTION_IDENTITY_KEY_VERSION',
  'RETENTION_IDENTITY_PUBLIC_KEY_BASE64',
  ...RETENTION_VAULT_KEY_PURPOSES.flatMap((purpose) => [
    `RETENTION_VAULT_${purpose}_KEY_VERSION`,
    `RETENTION_VAULT_${purpose}_PUBLIC_KEY_BASE64`,
  ]),
].sort();
const keyMaterial = /^RETENTION_(?:IDENTITY|VAULT)_/;
const privateOrSymmetric = /PRIVATE|OPEN_KEY|ENCRYPTION_KEY|DISCLOSURE/;

describe('retention envelope boundary of the user API', () => {
  it('reads every way a source reaches the library', () => {
    expect(
      [
        "import * as retention from '@repo/retention-data-access';",
        'export { openRetentionEnvelope } from "@repo/retention-data-access";',
        "export * from '@repo/retention-data-access';",
        'const retention = await import("@repo/retention-data-access");',
        "const retention = require('@repo/retention-data-access');",
        "import retention = require('@repo/retention-data-access');",
        "import { openRetentionEnvelope as open } from '@repo/retention-data-access';",
        "import type { RetentionOpenKeyring } from '@repo/retention-data-access';",
        "import { sealRetentionEnvelope } from '@repo/retention-data-access/src/envelope.js';",
        "import { sealRetentionEnvelope } from '@repo/retention-data-access';",
      ].map((source) => libraryUses(source).offenders),
    ).toEqual([
      ['namespace import'],
      ['re-export openRetentionEnvelope'],
      ['re-export of every export'],
      ['dynamic import'],
      ['dynamic import'],
      ['import-equals'],
      ['import openRetentionEnvelope'],
      ['import RetentionOpenKeyring'],
      ['deep import'],
      [],
    ]);
  });

  it('follows relative and # imports to a file that imports the library', () => {
    const sources: Record<string, string> = {
      'src/config/a.ts': "import './b.js';\nimport type { C } from '#compliance/retention/c.js';",
      'src/config/b.ts': "export { d } from '#compliance/retention/d.js';",
      'src/compliance/retention/d.ts':
        "import { sealRetentionEnvelope } from '@repo/retention-data-access';",
    };

    expect(runtimeLibraryImporters('src/config/a.ts', (path) => sources[path] ?? '')).toEqual({
      files: 3,
      importers: ['src/compliance/retention/d.ts'],
    });
  });

  it('keeps the env manifest CLI, which the infrastructure env check loads, off the retention library', () => {
    const keys = runtimeLibraryImporters('src/compliance/retention/config/retention-keys.ts');
    expect(keys.importers).toEqual(['src/compliance/retention/config/retention-keys.ts']);
    const manifest = runtimeLibraryImporters(
      'src/app/config/manifest/deployment-env-manifest.cli.ts',
    );
    expect(manifest.files).toBeGreaterThan(10);
    expect(manifest.importers).toEqual([]);
  });

  it('imports no envelope opening or private key reading from the retention library', () => {
    const sources = productionSources();
    const offenders = sources.flatMap(({ path, source }) =>
      libraryUses(source).offenders.map((offender) => `${path}: ${offender}`),
    );

    // Positive control: the sealing path does import the library.
    expect(
      sources.some(({ source }) => libraryUses(source).imported.includes('sealRetentionEnvelope')),
    ).toBe(true);
    expect(offenders).toEqual([]);
  });

  it('reads access log writes in any client or SQL form', () => {
    expect(
      [
        'await tx.retentionAccessLog.create({ data })',
        "await tx['retentionAccessLog'].createMany({ data })",
        'INSERT INTO "RetentionAccessLog" (id) VALUES ($1)',
        'insert into public."RetentionAccessLog" (id) values ($1)',
        'update "RetentionAccessLog" set "result" = $1',
        'DELETE FROM "RetentionAccessLog" log WHERE log.id = $1',
        'await tx.retentionAccessLog.findMany({ where })',
      ].map(writesAccessLog),
    ).toEqual([true, true, true, true, true, false, false]);
  });

  it('writes no retention access log', () => {
    const sources = productionSources();
    const sql = typedSqlSources(sources);
    // Positive control: the user API calls typed SQL, among it the worker's access log disposal.
    expect(sql.map(({ path }) => path)).toContain('disposeDueRetentionAccessLogs.sql');
    expect(
      [...sources, ...sql].filter(({ source }) => writesAccessLog(source)).map(({ path }) => path),
    ).toEqual([]);
  });

  it('keeps public keys, key versions and the identity HMAC key as the only retention key material', () => {
    const manifest = readJson('docker/env.manifest.json') as { entries: Array<{ key: string }> };
    const secretMount = readJson('docker/secret-mount.contract.json') as {
      requiredFiles: string[];
      optionalFiles: string[];
    };
    const registryKeys = ALL_ENV_KEYS.map(({ key }) => key);
    const manifestKeys = manifest.entries.map(({ key }) => key);
    const mountedKeys = [...secretMount.requiredFiles, ...secretMount.optionalFiles];

    for (const keys of [registryKeys, manifestKeys, mountedKeys]) {
      expect(keys.filter((key) => keyMaterial.test(key)).sort()).toEqual(expectedRetentionKeys);
      expect(
        keys.filter((key) => key.startsWith('RETENTION_') && privateOrSymmetric.test(key)),
      ).toEqual([]);
    }
  });
});
