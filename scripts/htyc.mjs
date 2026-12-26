#!/usr/bin/env node
// htyc entry dispatcher: `node scripts/htyc.mjs <subcommand> [args...]`.
//
// One table maps each subcommand to an agent module (repository-relative) and the fixed arguments it always gets. The
// package aliases (`pnpm claude:*`, `codex:*`, `plan:impact`) are subcommands of the same name with the same fixed
// arguments; the modules the hooks, skills, agent definitions and workflow guides call directly are `<host>:<module>`.
// The dispatcher runs the module in this process with process.argv set to [node, <module>, ...fixed, ...given], so the
// module's own main check (process.argv[1] against import.meta.url) and its argument parsing see what a direct
// `node <module> ...` run sees. The given arguments pass through unchanged, a leading `--` included; the cwd is the
// caller's. A missing or unknown subcommand writes the usage to stderr and exits 1: a Claude Code hook reads exit 2 as a
// blocked tool call. Node built-in modules only.
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const entry = (module, ...args) => Object.freeze({ module, args: Object.freeze(args) });
const agentModule = (name) => {
  const [host, module] = name.split(':');
  return [name, entry(`scripts/agents/${host}/${module}.mjs`)];
};

export const SUBCOMMANDS = Object.freeze({
  'claude:workflow': entry('scripts/agents/claude/workflow-entry.mjs'),
  'claude:preflight': entry('scripts/agents/claude/session-preflight.mjs', '--json'),
  'claude:native': entry('scripts/agents/claude/native-session.mjs'),
  'codex:workflow': entry('scripts/agents/codex/workflow-entry.mjs'),
  'codex:completion': entry('scripts/agents/codex/subagent-hook-records.mjs'),
  'codex:register': entry('scripts/agents/codex/task-registry.mjs', 'register'),
  'codex:accept': entry('scripts/agents/codex/task-registry.mjs', 'accept'),
  'codex:release': entry('scripts/agents/codex/task-registry.mjs', 'release'),
  'codex:delegate': entry('scripts/agents/codex/delegate-spec.mjs'),
  'codex:preflight': entry('scripts/agents/codex/session-preflight.mjs', '--json'),
  'plan:impact': entry('scripts/agents/common/plan-impact.mjs'),
  ...Object.fromEntries(
    [
      'claude:native-session',
      'claude:review-ledger-source',
      'claude:review-packet-open',
      'codex:review-ledger-source',
      'codex:session-preflight',
      'common:citation-check',
      'common:discovery-questions',
      'common:dispatch-stability',
      'common:edit-sensors',
      'common:evidence-selector',
      'common:identifier-mask',
      'common:mutation-harness',
      'common:plan-reference-check',
      'common:plan-shape-check',
      'common:prototype-probe',
      'common:quote-check',
      'common:red-reason-check',
      'common:review-adjudication',
      'common:review-context-inputs',
      'common:review-prejudgment-phrases',
      'common:review-runner',
      'common:review-stop-analysis',
      'common:review-watch',
      'common:runner-log-check',
      'common:runner-read-trace',
      'common:workflow-entry',
    ].map(agentModule),
  ),
});

export function usage() {
  return [
    'usage: node scripts/htyc.mjs <subcommand> [args...]',
    'subcommands:',
    ...Object.keys(SUBCOMMANDS).map((name) => `  ${name}`),
    '',
  ].join('\n');
}

const root = new URL('../', import.meta.url);
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [name, ...given] = process.argv.slice(2);
  const subcommand =
    name !== undefined && Object.hasOwn(SUBCOMMANDS, name) ? SUBCOMMANDS[name] : null;
  if (subcommand === null) {
    process.stderr.write(
      (name === undefined ? '' : `htyc: unknown subcommand: ${name}\n`) + usage(),
    );
    process.exitCode = 1;
  } else {
    const module = fileURLToPath(new URL(subcommand.module, root));
    process.argv = [process.argv[0], module, ...subcommand.args, ...given];
    await import(pathToFileURL(module).href);
  }
}
