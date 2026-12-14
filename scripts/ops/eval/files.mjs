// File helpers of the eval runner: content digests, the runner digest (the runner version that a spec's build input
// names) and the tracked JSON schemas every record is checked against before it is written.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { validateJson } from './json-schema.mjs';

export const RUNNER_DIRECTORY = import.meta.dirname;

export class EvalError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// JSON with object keys sorted at every level: the form of an image label and of a sameness comparison.
export const canonicalJson = (value) =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item,
  );

// The runner files: every file under the runner directory except tests, test fixtures, documents and dot files (an
// editor or Finder file). The image gets exactly these files under /opt/eval.
export function runnerFiles(directory = RUNNER_DIRECTORY) {
  const files = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const path = join(current, entry.name);
      const name = relative(directory, path).split(sep).join('/');
      if (entry.isDirectory()) {
        if (name !== 'fixtures' && name !== 'node_modules') walk(path);
      } else if (entry.isFile() && !name.endsWith('.test.mjs') && !name.endsWith('.md'))
        files.push(name);
    }
  };
  walk(directory);
  return files.sort();
}

export function runnerDigest(directory = RUNNER_DIRECTORY) {
  const lines = runnerFiles(directory).map(
    (name) => `${name}\0${sha256(readFileSync(join(directory, name)))}\n`,
  );
  return `sha256:${sha256(lines.join(''))}`;
}

const SCHEMAS = [
  'answer-table',
  'build',
  'conditions',
  'manifest',
  'mask',
  'result',
  'spec',
  'usage',
];
const schemas = new Map();

function schema(name) {
  if (!SCHEMAS.includes(name)) throw new TypeError(`unknown schema ${name}`);
  if (!schemas.has(name))
    schemas.set(
      name,
      JSON.parse(readFileSync(join(RUNNER_DIRECTORY, 'schemas', `${name}.schema.json`), 'utf8')),
    );
  return schemas.get(name);
}

export const checkJson = (name, value) => validateJson(schema(name), value);

// Writes a record only after it passes its schema.
export function writeJson(path, name, value) {
  const errors = checkJson(name, value);
  if (errors.length) throw new EvalError('schema-invalid', `${name}: ${errors.join('; ')}`);
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}
