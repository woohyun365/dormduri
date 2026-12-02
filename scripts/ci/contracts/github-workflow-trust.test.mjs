import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const workflowDirectory = resolve(repoRoot, '.github/workflows');
const workflowFiles = readdirSync(workflowDirectory)
  .filter((fileName) => fileName.endsWith('.yml') || fileName.endsWith('.yaml'))
  .sort();

function readWorkflow(fileName) {
  return readFileSync(resolve(workflowDirectory, fileName), 'utf8');
}

// Local composite actions run their steps inside the calling job, so their external actions need the same pins.
const actionDirectory = resolve(repoRoot, '.github/actions');
const actionFiles = readdirSync(actionDirectory, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => `${entry.name}/action.yml`)
  .filter((path) => existsSync(resolve(actionDirectory, path)))
  .sort();

function externalActionReferences(source) {
  return [...source.matchAll(/^\s*-?\s*uses:\s*([^\s@]+)@([^\s#]+)/gmu)]
    .filter(([, owner]) => !owner.startsWith('./'))
    .map(([, owner, reference]) => ({ owner, reference }));
}

function checkoutBlocks(source) {
  const lines = source.split('\n');
  const blocks = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.includes('uses: actions/checkout@')) continue;

    const indent = line.search(/\S/u);
    const block = [line];
    for (let next = index + 1; next < lines.length; next += 1) {
      const nextLine = lines[next];
      const nextIndent = nextLine.search(/\S/u);
      if (nextLine.trim() && nextIndent >= 0 && nextIndent < indent) break;
      block.push(nextLine);
    }
    blocks.push(block.join('\n'));
  }

  return blocks;
}

function checkoutPersistsCredentials(block) {
  return !/^\s+persist-credentials:\s+false\s*$/mu.test(block);
}

// A literal /tmp path with the repository prefix (dormduri, or the former knu) instead of $RUNNER_TEMP.
function usesLiteralRepositoryTemporaryPath(source) {
  return /\/tmp\/(?:dormduri|knu)-[^\s'"`]+/u.test(source);
}

// Write scopes are allowed only in these jobs (production-web-baseline D-WB5, production-api-baseline D-AB12,
// backoffice-foundation D-BF16): OIDC for the AWS roles, provenance attestation after approval, and the deploy tag and
// Release. The three CD workflows have the same job shape (backoffice-cd adds a read-only schema gate job). Every other job
// and workflow stays read-only.
const CD_WRITE_SCOPES = Object.freeze({
  build: Object.freeze(['id-token']),
  deploy: Object.freeze(['id-token', 'attestations']),
  tag: Object.freeze(['id-token']),
  record: Object.freeze(['contents']),
});
// The deploy workflow calls the three CD workflows from one job each. A called workflow can only keep or lower the scopes
// of the job that calls it, so each calling job grants the union of the CD job scopes and runs no step itself.
const CD_CALL_SCOPES = Object.freeze(['contents', 'id-token', 'attestations']);
export const DESIGNATED_WRITE_SCOPES = Object.freeze({
  'web-cd.yml': CD_WRITE_SCOPES,
  'api-cd.yml': CD_WRITE_SCOPES,
  'backoffice-cd.yml': CD_WRITE_SCOPES,
  'deploy.yml': Object.freeze({
    api: CD_CALL_SCOPES,
    backoffice: CD_CALL_SCOPES,
    web: CD_CALL_SCOPES,
  }),
  // The cache-warm prune job deletes earlier dev cache entries through the REST API
  // (docs/architecture/platform/monorepo-ci.md "Build와 cache 경계").
  'cache-warm.yml': Object.freeze({ prune: Object.freeze(['actions']) }),
});

// Every `<scope>: write` line with the job whose permissions block holds it ('' outside a job permissions block).
export function writeScopeLines(source) {
  const found = [];
  let inJobs = false;
  let job = '';
  let inPermissions = false;
  for (const line of source.split('\n')) {
    if (/^jobs:\s*$/u.test(line)) inJobs = true;
    else if (/^\S/u.test(line)) inJobs = false;
    const jobName = inJobs ? /^ {2}([A-Za-z0-9_-]+):\s*$/u.exec(line)?.[1] : undefined;
    if (jobName) {
      job = jobName;
      inPermissions = false;
      continue;
    }
    if (inJobs && /^ {4}permissions:\s*$/u.test(line)) {
      inPermissions = true;
      continue;
    }
    if (inPermissions && !/^ {6}\S/u.test(line)) inPermissions = false;
    // A one-line value: `permissions: write-all` grants every scope, and a flow mapping `{ contents: write }` grants
    // its write entries. A job-level line belongs to that job; any other line is outside a designated job.
    const inline = /^( *)permissions:\s*([^\s#].*?)\s*$/u.exec(line);
    if (inline) {
      const owner = inJobs && inline[1].length === 4 ? job : '';
      if (/^['"]?write-all['"]?(?:\s+#.*)?$/u.test(inline[2]))
        found.push({ job: owner, scope: 'write-all' });
      for (const entry of inline[2].matchAll(/([a-z-]+)\s*:\s*['"]?write\b/gu))
        found.push({ job: owner, scope: entry[1] });
      continue;
    }
    // A block entry: the value may be quoted and the line may end with a comment (YAML gives the same scope).
    const write = /^\s+([a-z-]+):\s+(['"]?)write\2\s*(?:#.*)?$/u.exec(line);
    if (write) found.push({ job: inPermissions ? job : '', scope: write[1] });
  }
  return found;
}

export function undesignatedWriteScopes(fileName, source) {
  const allowed = DESIGNATED_WRITE_SCOPES[fileName] ?? {};
  return writeScopeLines(source).filter(
    ({ job, scope }) => !job || !(allowed[job] ?? []).includes(scope),
  );
}

function jobLevelFieldCount(source, field) {
  return [...source.matchAll(new RegExp(`^ {4}${field}:`, 'gmu'))].length;
}

test('external GitHub Actions stay pinned to immutable full commit SHAs', () => {
  const sources = [
    ...workflowFiles.map((fileName) => [fileName, readWorkflow(fileName)]),
    ...actionFiles.map((path) => [path, readFileSync(resolve(actionDirectory, path), 'utf8')]),
  ];
  assert.ok(actionFiles.length > 0, 'the local setup action must be checked');
  for (const [fileName, source] of sources) {
    const references = externalActionReferences(source);
    // Every external `uses:` line must read as owner@ref (a reference without `@` fails here). Each workflow declares at
    // least one external action; a composite action of run steps only (a CD common step) may declare none.
    const externalUses = [...source.matchAll(/^\s*-?\s*uses:\s*(\S+)/gmu)].filter(
      ([, target]) => !target.startsWith('./'),
    );
    assert.equal(
      references.length,
      externalUses.length,
      `${fileName}: every external uses line is read`,
    );
    if (workflowFiles.includes(fileName))
      assert.ok(references.length > 0, `${fileName} must declare at least one external action`);
    for (const { owner, reference } of references) {
      assert.match(reference, /^[a-f0-9]{40}$/u, `${fileName}: ${owner}@${reference}`);
    }
  }
});

// The only workflow that may delete caches runs from dev pushes and manual dispatch, never from a pull request, and only
// its prune job holds the write scope.
test('the cache-warm workflow keeps cache deletion off pull request events', () => {
  const source = readWorkflow('cache-warm.yml');
  const trigger = source.slice(source.indexOf('\non:\n'), source.search(/^permissions:/mu));
  assert.deepEqual(
    [...trigger.matchAll(/^ {2}([a-z_]+):/gmu)].map((match) => match[1]),
    ['push', 'workflow_dispatch'],
  );
  assert.match(trigger, /^ {4}branches:\n {6}- dev$/mu);
  assert.deepEqual(writeScopeLines(source), [{ job: 'prune', scope: 'actions' }]);
  for (const fileName of workflowFiles.filter((name) => name !== 'cache-warm.yml')) {
    assert.ok(
      !writeScopeLines(readWorkflow(fileName)).some(({ scope }) => scope === 'actions'),
      `${fileName} must not hold actions: write`,
    );
  }
});

test('workflows retain explicit read-only permissions and bounded job timeouts', () => {
  for (const fileName of workflowFiles) {
    const source = readWorkflow(fileName);
    assert.match(source, /^permissions:\n\s+contents:\s+read\s*$/mu, fileName);
    assert.deepEqual(undesignatedWriteScopes(fileName, source), [], fileName);
    assert.equal(
      jobLevelFieldCount(source, 'runs-on'),
      jobLevelFieldCount(source, 'timeout-minutes'),
      `${fileName} must bound every runner job`,
    );
  }
});

test('workflows avoid privileged PR triggers and direct untrusted PR shell interpolation', () => {
  for (const fileName of workflowFiles) {
    const source = readWorkflow(fileName);
    assert.doesNotMatch(source, /^\s*pull_request_target:/mu, fileName);
    assert.doesNotMatch(
      source,
      /^\s*run:\s*.*\$\{\{\s*github\.(?:event|head_ref|base_ref)/gmu,
      fileName,
    );
  }
});

test('trust checks identify checkout credential persistence and literal temp paths', () => {
  const unsafeCheckout = `
      - name: Checkout
        uses: actions/checkout@${'a'.repeat(40)}
  `;
  const safeCheckout = `${unsafeCheckout.trimEnd()}
        with:
          persist-credentials: false
  `;

  assert.equal(checkoutPersistsCredentials(checkoutBlocks(unsafeCheckout)[0]), true);
  assert.equal(checkoutPersistsCredentials(checkoutBlocks(safeCheckout)[0]), false);
  assert.equal(usesLiteralRepositoryTemporaryPath('output=/tmp/dormduri-result.json'), true);
  assert.equal(usesLiteralRepositoryTemporaryPath('output=/tmp/knu-result.json'), true);
  assert.equal(
    usesLiteralRepositoryTemporaryPath('output=$RUNNER_TEMP/dormduri-result.json'),
    false,
  );
});

test('checkout steps disable persisted credentials when workflows do not push', () => {
  for (const fileName of workflowFiles) {
    for (const block of checkoutBlocks(readWorkflow(fileName))) {
      assert.equal(checkoutPersistsCredentials(block), false, fileName);
    }
  }
});

test('workflow-generated temporary output uses the runner-owned temporary directory', () => {
  for (const fileName of workflowFiles) {
    assert.equal(usesLiteralRepositoryTemporaryPath(readWorkflow(fileName)), false, fileName);
  }
});

test('a write scope outside the designated web-cd jobs is rejected', () => {
  const workflow = (jobs) => `name: x\npermissions:\n  contents: read\njobs:\n${jobs}`;
  const job = (name, scopes) =>
    `  ${name}:\n    runs-on: ubuntu-26.04\n    permissions:\n${scopes
      .map((scope) => `      ${scope}\n`)
      .join('')}    steps:\n      - run: true\n`;
  const designated = workflow(
    [
      job('build', ['contents: read', 'id-token: write']),
      job('deploy', ['contents: read', 'id-token: write', 'attestations: write']),
      job('tag', ['contents: read', 'id-token: write']),
      job('record', ['contents: write']),
    ].join(''),
  );
  assert.deepEqual(undesignatedWriteScopes('web-cd.yml', designated), []);
  for (const [fileName, source, expected] of [
    ['ci.yml', designated, 5],
    ['web-cd.yml', workflow(job('build', ['contents: write'])), 1],
    ['web-cd.yml', workflow(job('smoke', ['id-token: write'])), 1],
    ['web-cd.yml', workflow(job('record', ['contents: write', 'packages: write'])), 1],
    [
      'web-cd.yml',
      `name: x\npermissions:\n  contents: write\njobs:\n${job('build', ['id-token: write'])}`,
      1,
    ],
    [
      'ci.yml',
      workflow(
        '  build:\n    runs-on: ubuntu-26.04\n    permissions: write-all\n    steps:\n      - run: true\n',
      ),
      1,
    ],
    [
      'ci.yml',
      workflow(
        '  build:\n    runs-on: ubuntu-26.04\n    permissions: { contents: write, id-token: write }\n    steps:\n      - run: true\n',
      ),
      2,
    ],
    [
      'web-cd.yml',
      `name: x\npermissions: write-all\njobs:\n${job('build', ['id-token: write'])}`,
      1,
    ],
  ]) {
    assert.equal(
      undesignatedWriteScopes(fileName, source).length,
      expected,
      `${fileName}\n${source}`,
    );
  }
});

// api-cd has the same job shape and scopes as web-cd (production-api-baseline D-AB12). Its designation does not widen
// web-cd, and neither designation lets another workflow or job hold a write scope.
test('a write scope outside the designated api-cd jobs is rejected', () => {
  const workflow = (jobs) => `name: x\npermissions:\n  contents: read\njobs:\n${jobs}`;
  const job = (name, scopes) =>
    `  ${name}:\n    runs-on: ubuntu-26.04\n    permissions:\n${scopes
      .map((scope) => `      ${scope}\n`)
      .join('')}    steps:\n      - run: true\n`;
  const designated = workflow(
    [
      job('build', ['contents: read', 'id-token: write']),
      job('deploy', ['contents: read', 'id-token: write', 'attestations: write']),
      job('tag', ['contents: read', 'id-token: write']),
      job('record', ['contents: write']),
    ].join(''),
  );
  assert.deepEqual(undesignatedWriteScopes('api-cd.yml', designated), []);
  for (const [fileName, source, expected] of [
    ['infra-ci.yml', designated, 5],
    ['api-ci.yml', designated, 5],
    ['api-cd.yml', workflow(job('build', ['attestations: write'])), 1],
    ['api-cd.yml', workflow(job('migrate', ['id-token: write'])), 1],
    ['api-cd.yml', workflow(job('tag', ['contents: write'])), 1],
    ['api-cd.yml', workflow(job('record', ['contents: write', 'id-token: write'])), 1],
    [
      'api-cd.yml',
      `name: x\npermissions:\n  id-token: write\njobs:\n${job('deploy', ['id-token: write'])}`,
      1,
    ],
    [
      'api-cd.yml',
      workflow(
        '  deploy:\n    runs-on: ubuntu-26.04\n    permissions: write-all\n    steps:\n      - run: true\n',
      ),
      1,
    ],
    // YAML gives the same write scope to a quoted value or a line with a trailing comment.
    ['api-cd.yml', workflow(job('record', ['contents: write', 'packages: write # ghcr'])), 1],
    ['api-cd.yml', workflow(job('record', ["contents: 'write'", 'packages: "write"'])), 1],
    // backoffice-cd의 schema gate job은 Actions 실행을 읽기만 한다.
    ['backoffice-cd.yml', workflow(job('schema', ['actions: write'])), 1],
    ['backoffice-cd.yml', workflow(job('schema', ['id-token: write'])), 1],
    ['ci.yml', workflow(job('build', ['contents: write  # needed'])), 1],
    [
      'ci.yml',
      `name: x\npermissions:\n  contents: read\n  id-token: write # x\njobs:\n${job('build', ['contents: read'])}`,
      1,
    ],
    [
      'ci.yml',
      workflow(
        '  build:\n    runs-on: ubuntu-26.04\n    permissions: { contents: "write" }\n    steps:\n      - run: true\n',
      ),
      1,
    ],
  ]) {
    assert.equal(
      undesignatedWriteScopes(fileName, source).length,
      expected,
      `${fileName}\n${source}`,
    );
  }
  assert.deepEqual(
    Object.keys(DESIGNATED_WRITE_SCOPES).sort(),
    ['api-cd.yml', 'backoffice-cd.yml', 'cache-warm.yml', 'deploy.yml', 'web-cd.yml'],
    'only the three CD workflows, the jobs that call them and the cache-warm prune job hold designated write scopes',
  );
  assert.deepEqual(
    [...CD_CALL_SCOPES].sort(),
    [...new Set(Object.values(CD_WRITE_SCOPES).flat())].sort(),
    'a calling job grants exactly the scopes the CD jobs use',
  );
  const deploy = readWorkflow('deploy.yml');
  for (const job of Object.keys(DESIGNATED_WRITE_SCOPES['deploy.yml'])) {
    const block = new RegExp(`^ {2}${job}:\n((?: {4}.*\n|\n)+)`, 'mu').exec(deploy)?.[1] ?? '';
    assert.match(
      block,
      /^ {4}uses: \.\/\.github\/workflows\/(?:api|backoffice|web)-cd\.yml$/mu,
      job,
    );
    assert.doesNotMatch(block, /^ {4}steps:/mu, `${job} runs no step of its own`);
  }
  assert.deepEqual(DESIGNATED_WRITE_SCOPES['cache-warm.yml'], { prune: ['actions'] });
  assert.deepEqual(DESIGNATED_WRITE_SCOPES['api-cd.yml'], DESIGNATED_WRITE_SCOPES['web-cd.yml']);
  assert.deepEqual(
    DESIGNATED_WRITE_SCOPES['backoffice-cd.yml'],
    DESIGNATED_WRITE_SCOPES['web-cd.yml'],
  );
});
