// A fake `docker` client for the docker backend and build tests: an executable in a temporary directory that records
// each call (argv, stdin and the client env values the runner sets) to calls.jsonl and answers from behavior.json.
// It runs no container and no image build.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SCRIPT = `
const fs = require('fs');
const path = require('path');
const behavior = JSON.parse(fs.readFileSync(path.join(__dirname, 'behavior.json'), 'utf8'));
const argv = process.argv.slice(2);
let kind = argv[0];
if (argv[0] === 'image') kind = 'inspect';
if (argv[0] === 'compose') {
  kind = argv.find((word) => ['up', 'exec', 'down'].includes(word));
  // The executor goes through the in-container wrapper: node <in-container.mjs> executor --seconds <cap> -- claude …
  if (kind === 'exec' && argv[argv.indexOf('trial') + 3] === 'executor') kind = 'executor';
}
let stdin = '';
try {
  stdin = fs.readFileSync(0, 'utf8');
} catch {}
const env = {};
for (const name of ['ANTHROPIC_API_KEY', 'EVAL_IMAGE', 'EVAL_CPUS', 'EVAL_MEM_LIMIT', 'EVAL_OUTPUT_DIR'])
  env[name] = process.env[name] ?? null;
fs.appendFileSync(path.join(__dirname, 'calls.jsonl'), JSON.stringify({ kind, argv, stdin, env }) + '\\n');
const answer = behavior[kind] ?? {};
if (kind === 'build' && (answer.exit ?? 0) === 0)
  fs.writeFileSync(argv[argv.indexOf('--iidfile') + 1], answer.iid ?? 'sha256:' + 'b'.repeat(64));
for (const line of answer.lines ?? []) process.stdout.write(line + '\\n');
if (answer.stdout) process.stdout.write(answer.stdout);
if (answer.stderr) process.stderr.write(answer.stderr);
setTimeout(() => process.exit(answer.exit ?? 0), answer.sleepMs ?? 0);
`;

// Creates the fake client under <root>/bin/docker. `set(behavior)` replaces the answers by call kind (inspect, build,
// up, exec, executor, down: { exit, stdout, stderr, lines, sleepMs, iid }); `calls()` reads the recorded calls.
export function createFakeDocker(root) {
  const bin = join(root, 'bin');
  mkdirSync(bin, { recursive: true });
  const docker = join(bin, 'docker');
  writeFileSync(docker, `#!${process.execPath}\n${SCRIPT}`);
  chmodSync(docker, 0o755);
  writeFileSync(join(bin, 'calls.jsonl'), '');
  const set = (behavior) => writeFileSync(join(bin, 'behavior.json'), JSON.stringify(behavior));
  set({});
  const calls = () =>
    readFileSync(join(bin, 'calls.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  return { bin, docker, set, calls };
}
