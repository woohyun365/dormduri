import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { PROFILES } from './ci-targets.mjs';

// The Monorepo CI workflow decides two things in GitHub expressions: which run a new push cancels (the concurrency group)
// and which profile job runs (its `if`). This test evaluates those expressions on event and plan output fixtures with a
// small evaluator of the expression syntax they use: literals, context properties, `!`, `==`, `!=`, `&&`, `||`,
// parentheses, `always()` and `cancelled()` (a fixture run is not cancelled). Like GitHub, `==` compares strings without case, `&&` and `||` return an operand, and
// false, 0, '' and null are falsy.
const workflow = readFileSync(
  new URL('../../../.github/workflows/ci.yml', import.meta.url),
  'utf8',
);

function tokens(source) {
  const result = [];
  const pattern =
    /\s*(?:(?<string>'(?:[^']|'')*')|(?<number>\d+(?:\.\d+)?)|(?<op>==|!=|&&|\|\||[!().,])|(?<word>[A-Za-z_][\w-]*))/uy;
  let index = 0;
  while (index < source.length) {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    if (!match) {
      if (/^\s*$/u.test(source.slice(index))) break;
      throw new Error(`cannot read the expression at: ${source.slice(index)}`);
    }
    index = pattern.lastIndex;
    const { string, number, op, word } = match.groups;
    if (string !== undefined)
      result.push({ type: 'value', value: string.slice(1, -1).replaceAll("''", "'") });
    else if (number !== undefined) result.push({ type: 'value', value: Number(number) });
    else if (op !== undefined) result.push({ type: op });
    else result.push({ type: 'word', value: word });
  }
  return result;
}

const truthy = (value) =>
  !(value === false || value === 0 || value === '' || value === null || Number.isNaN(value));

function looseEqual(left, right) {
  if (typeof left === 'string' && typeof right === 'string')
    return left.toLowerCase() === right.toLowerCase();
  if (typeof left === typeof right) return left === right;
  const number = (value) =>
    value === null ? 0 : value === true ? 1 : value === false ? 0 : Number(value);
  return number(left) === number(right);
}

function evaluate(expression, context) {
  const list = tokens(expression);
  let position = 0;
  const peek = () => list[position]?.type;
  const take = (type) => {
    if (peek() !== type) throw new Error(`expected ${type} in ${expression}`);
    return list[position++];
  };
  const primary = () => {
    if (peek() === '!') {
      position += 1;
      return !truthy(primary());
    }
    if (peek() === '(') {
      position += 1;
      const value = or();
      take(')');
      return value;
    }
    if (peek() === 'value') return list[position++].value;
    const word = take('word').value;
    if (word === 'true' || word === 'false') return word === 'true';
    if (word === 'null') return null;
    if (peek() === '(') {
      take('(');
      take(')');
      if (word === 'always') return true;
      if (word === 'cancelled') return false;
      throw new Error(`unknown function ${word}`);
    }
    let value = context[word] ?? null;
    while (peek() === '.') {
      position += 1;
      const key = take('word').value;
      value = value === null || typeof value !== 'object' ? null : (value[key] ?? null);
    }
    return value;
  };
  const comparison = () => {
    let left = primary();
    while (peek() === '==' || peek() === '!=') {
      const op = list[position++].type;
      const right = primary();
      left = op === '==' ? looseEqual(left, right) : !looseEqual(left, right);
    }
    return left;
  };
  const and = () => {
    let left = comparison();
    while (peek() === '&&') {
      position += 1;
      const right = comparison();
      left = truthy(left) ? right : left;
    }
    return left;
  };
  const or = () => {
    let left = and();
    while (peek() === '||') {
      position += 1;
      const right = and();
      left = truthy(left) ? left : right;
    }
    return left;
  };
  const value = or();
  if (position !== list.length) throw new Error(`unread tokens in ${expression}`);
  return value;
}

// A value that may hold `${{ }}` expressions, evaluated like a GitHub workflow field.
function field(value, context) {
  const whole = /^\$\{\{(.*)\}\}$/su.exec(value.trim());
  if (whole) return evaluate(whole[1], context);
  return value.replace(/\$\{\{(.*?)\}\}/gu, (_, expression) =>
    String(evaluate(expression, context) ?? ''),
  );
}

function topLevelConcurrency() {
  const block = /^concurrency:\n((?: {2}.+\n)+)/mu.exec(workflow)?.[1] ?? '';
  return {
    group: /^ {2}group: (.+)$/mu.exec(block)?.[1],
    cancel: /^ {2}cancel-in-progress: (.+)$/mu.exec(block)?.[1],
  };
}

function jobIf(job) {
  const start = workflow.indexOf(`\n  ${job}:\n`);
  assert.ok(start >= 0, `job ${job} is in ci.yml`);
  const rest = workflow.slice(start + 1);
  const end = rest.slice(1).search(/\n {2}[a-z_-]+:\n/u);
  const block = end < 0 ? rest : rest.slice(0, end + 1);
  return /^ {4}if: (.+)$/mu.exec(block)?.[1];
}

const pushContext = (ref, sha) => ({
  github: { workflow: 'Monorepo CI', event_name: 'push', ref, sha, event: {} },
});
const pullRequestContext = (number, sha) => ({
  github: {
    workflow: 'Monorepo CI',
    event_name: 'pull_request',
    ref: `refs/pull/${number}/merge`,
    sha,
    event: { pull_request: { number } },
  },
});

// RED 7: each dev push runs to the end, so three pushes in a row get three groups that do not cancel; pull request and
// main pushes keep only their newest run.
test('consecutive dev pushes run in their own concurrency groups and cancel nothing', () => {
  const { group, cancel } = topLevelConcurrency();
  assert.ok(group && cancel, 'ci.yml has a top-level concurrency group');
  const dev = ['a1', 'b2', 'c3'].map((sha) => pushContext('refs/heads/dev', sha));
  const groups = dev.map((context) => field(group, context));
  assert.equal(new Set(groups).size, 3, `dev push groups: ${groups.join(', ')}`);
  for (const context of dev) assert.equal(truthy(field(cancel, context)), false);

  const pull = [pullRequestContext(7, 'a1'), pullRequestContext(7, 'b2')];
  assert.equal(field(group, pull[0]), field(group, pull[1]));
  assert.notEqual(field(group, pull[0]), field(group, pullRequestContext(8, 'a1')));
  assert.equal(truthy(field(cancel, pull[0])), true);

  const main = [pushContext('refs/heads/main', 'a1'), pushContext('refs/heads/main', 'b2')];
  assert.equal(field(group, main[0]), field(group, main[1]));
  assert.equal(truthy(field(cancel, main[0])), true);
  assert.notEqual(field(group, main[0]), field(group, dev[0]));
});

// RED 8: a profile job without rows does not run (and reports success to a required check), so the CI summary runs
// always and judges the plan's row counts with the profile results (ci-summary.test.mjs).
test('a profile job runs only when the plan gave it rows, and the CI summary always runs', () => {
  const plan = (count) => ({
    needs: {
      plan: {
        outputs: Object.fromEntries(PROFILES.map((profile) => [`${profile}_count`, count])),
      },
    },
  });
  for (const profile of PROFILES) {
    const condition = jobIf(profile);
    assert.ok(condition, `${profile} has an if`);
    assert.equal(truthy(field(condition, plan('0'))), false, `${profile} with no row`);
    assert.equal(truthy(field(condition, plan('3'))), true, `${profile} with rows`);
    assert.equal(truthy(field(condition, plan('10'))), true, `${profile} with ten rows`);
  }
  assert.equal(truthy(field(jobIf('ci-summary'), plan('0'))), true);
  const summary = workflow.slice(workflow.indexOf('\n  ci-summary:'));
  for (const job of ['plan', ...PROFILES, 'lifecycle_gate'])
    assert.match(summary, new RegExp(`\\n {6}- ${job}\\n`, 'u'), `the summary needs ${job}`);
  for (const profile of PROFILES) {
    assert.match(
      summary,
      new RegExp(`"${profile}":"\\$\\{\\{ needs\\.plan\\.outputs\\.${profile}_count \\}\\}"`, 'u'),
    );
    assert.match(
      summary,
      new RegExp(`"${profile}":"\\$\\{\\{ needs\\.${profile}\\.result \\}\\}"`, 'u'),
    );
  }
});

test('the evaluator reads the expression syntax the workflow uses', () => {
  const context = { github: { ref: 'refs/heads/dev', sha: 'abc', event: { pull_request: null } } };
  assert.equal(
    evaluate(
      "github.event.pull_request.number || (github.ref == 'refs/heads/dev' && github.sha) || github.ref",
      context,
    ),
    'abc',
  );
  assert.equal(evaluate("github.ref == 'REFS/HEADS/DEV'", context), true);
  assert.equal(evaluate("!(github.ref != 'refs/heads/dev')", context), true);
  assert.equal(evaluate("'0' != '0'", context), false);
  assert.equal(evaluate('always()', context), true);
  assert.equal(evaluate('always() && !cancelled()', context), true);
  assert.throws(() => evaluate('contains()', context), /unknown function contains/u);
});

// OSS-RL P7 ③a (plan 3.8 ③a contract goal 3): the governance job reads the evidence selector index a dev push run
// uploaded (actions: read). Only the agent workflow row gets the job token for that download, and a full run's agent
// workflow row uploads the commit's index under the name the pull request rows and local `fetch` ask for.
function jobBlock(job) {
  const start = workflow.indexOf(`\n  ${job}:\n`);
  assert.ok(start >= 0, `job ${job} is in ci.yml`);
  const rest = workflow.slice(start + 1);
  const end = rest.slice(1).search(/\n {2}[a-z_-]+:\n/u);
  return end < 0 ? rest : rest.slice(0, end + 1);
}

function stepBlock(block, name) {
  const start = block.indexOf(`- name: ${name}\n`);
  assert.ok(start >= 0, `P7③a R5: step ${name} is in the job`);
  const rest = block.slice(start);
  const end = rest.slice(1).search(/\n {6}- name: /u);
  return end < 0 ? rest : rest.slice(0, end + 1);
}

test('only the agent workflow row gets the token and a full run uploads its evidence selector index (P7③a RED R5)', () => {
  const governance = jobBlock('governance');
  assert.match(
    governance,
    /^ {4}permissions:\n {6}contents: read\n {6}actions: read\n/mu,
    'P7③a R5: the governance job reads the run artifacts',
  );
  const row = (id, mode = 'pr') => ({
    matrix: { row: { id } },
    github: { token: 'job-token', sha: 'f'.repeat(40) },
    needs: { plan: { outputs: { mode } } },
    runner: { temp: '/runner/temp' },
  });
  const targets = stepBlock(governance, 'Run row targets');
  const token = /^ {10}GH_TOKEN: (.+)$/mu.exec(targets)?.[1];
  assert.ok(token, 'P7③a R5: the row targets step sets GH_TOKEN');
  assert.equal(field(token, row('agent-workflow')), 'job-token');
  assert.equal(field(token, row('repo-policy')), '');
  const upload = stepBlock(governance, 'Upload evidence selector index');
  const condition = /^ {8}if: (.+)$/mu.exec(upload)?.[1];
  assert.equal(truthy(field(condition, row('agent-workflow', 'full'))), true);
  assert.equal(truthy(field(condition, row('agent-workflow', 'pr'))), false);
  assert.equal(truthy(field(condition, row('repo-policy', 'full'))), false);
  assert.match(
    upload,
    /^ {8}uses: actions\/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7\.0\.2$/mu,
  );
  const value = (key) =>
    field(
      new RegExp(`^ {10}${key}: (.+)$`, 'mu').exec(upload)?.[1] ?? '',
      row('agent-workflow', 'full'),
    );
  assert.equal(value('name'), `evidence-selector-index-${'f'.repeat(40)}`);
  assert.equal(value('path'), `/runner/temp/evidence-selector-index/${'f'.repeat(40)}.json`);
  assert.equal(value('if-no-files-found'), 'error');
  assert.equal(value('retention-days'), '30');
  // A re-run of the row in the same run uploads the same name again: the newer index replaces the earlier one instead of
  // failing the row on an artifact that already exists.
  assert.equal(
    value('overwrite'),
    'true',
    'P7③a review r1: a re-run of the dev push row replaces the index artifact of its run',
  );
});

test('the agent workflow row sets up Node.js as the dev push run that builds the index does (P7③a review r1)', () => {
  // The pull request row compares its Node.js with the index's exactly (evidence-selector.mjs ciSelection), and the dev
  // push row that builds the index installs through setup-workspace. Both resolve the same action and version.
  const action = readFileSync(
    new URL('../../../.github/actions/setup-workspace/action.yml', import.meta.url),
    'utf8',
  );
  const setup = (block) => ({
    uses: /^ *uses: (actions\/setup-node@\S+)/mu.exec(block)?.[1] ?? null,
    version: /^ *node-version: (.+)$/mu.exec(block)?.[1] ?? null,
    versionFile: /^ *node-version-file:/mu.test(block),
  });
  const start = action.indexOf('    - name: Setup Node.js\n');
  assert.ok(start >= 0, 'setup-workspace has a Setup Node.js step');
  const rest = action.slice(start + 1);
  const end = rest.search(/\n {4}- name: /u);
  const workspace = setup(end < 0 ? rest : rest.slice(0, end + 1));
  const row = setup(stepBlock(jobBlock('governance'), 'Setup Node.js'));
  assert.ok(
    row.uses && row.version,
    'the governance job sets up Node.js for rows that install nothing',
  );
  assert.deepEqual(
    row,
    workspace,
    'P7③a review r1: the pull request agent row resolves Node.js as the dev push row that builds the index',
  );
});
