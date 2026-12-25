import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { format, resolveConfig } from 'prettier';

import {
  misplacedSpecifiers,
  packageImports,
  readContextGraph,
  readManifest,
  unnameableFiles,
} from './context-graph.support.js';

// Usage: pnpm --dir apps/api context:specifiers [--check]
// Writes the # specifiers and the package.json imports that context-manifest.json stands for, then formats the files it
// changed. The result depends on the manifest and the files only, so a second run changes nothing. --check writes
// nothing and exits 1 when a run would change a file.
const apiRoot = process.cwd();
const check = process.argv.includes('--check');
const manifest = readManifest(apiRoot);
const { files, unresolved } = readContextGraph(apiRoot, manifest);
if (unresolved.length > 0) {
  console.error(`Nothing is written while an import names no file:\n${unresolved.join('\n')}`);
  process.exit(1);
}
const unnameable = unnameableFiles(manifest, files);
if (unnameable.length > 0) {
  console.error(
    `Nothing is written while a file has the specifier of another module:\n${unnameable.join('\n')}`,
  );
  process.exit(1);
}
let lines = 0;
const changed: string[] = [];

async function save(file: string, before: string, after: string) {
  const path = join(apiRoot, file);
  const formatted = await format(after, { ...(await resolveConfig(path)), filepath: path });
  if (formatted === before) return;
  changed.push(file);
  if (!check) writeFileSync(path, formatted);
}

for (const file of files) {
  const text = readFileSync(join(apiRoot, file), 'utf8');
  const uses = misplacedSpecifiers(apiRoot, manifest, file, text);
  if (uses.length === 0) continue;
  lines += uses.length;
  let next = text;
  for (const { start, end, expected } of uses.toReversed()) {
    next = `${next.slice(0, start)}'${expected}'${next.slice(end)}`;
  }
  await save(file, text, next);
}

const packageText = readFileSync(join(apiRoot, 'package.json'), 'utf8');
const packageJson = JSON.parse(packageText) as Record<string, unknown>;
// Assigning keeps the place of the key, so a run changes nothing else in the file.
packageJson.imports = packageImports(manifest);
await save('package.json', packageText, JSON.stringify(packageJson, null, 2));

console.log(`${check ? 'Would change' : 'Changed'} ${changed.length} files, ${lines} specifiers`);
if (check && changed.length > 0) {
  console.error(changed.join('\n'));
  process.exit(1);
}
