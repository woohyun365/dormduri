// cd-workflow-text.mjs의 composite action 펼치기와 CD 공통 단계 action(.github/actions/cd-*)의 불변 조건. CD 계약 test 셋은
// 펼친 글을 읽으므로, 펼치기가 caller 값·조건을 잃거나 action이 입력을 script에 직접 넣으면 그 test들이 보는 글이 실제
// 실행과 달라진다.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

import {
  buildImages,
  evaluate,
  expandActions,
  localActions,
  pairs,
  readAction,
  runScript,
  stepEnv,
  steps,
} from './cd-workflow-text.mjs';
import { STAGES } from '../../release/scripts/release-record.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');

const FIXTURE_ACTION = `name: Fixture
description: Two steps.

inputs:
  role:
    description: A role.
    required: true
  images:
    description: Lines.
    required: true
  mode:
    description: A mode.
    required: false
    default: 'serving'

outputs:
  summary:
    description: A summary.
    value: \${{ steps.smoke.outputs.summary }}

runs:
  using: composite
  steps:
    # 첫 step 설명
    - name: First
      id: smoke
      shell: bash
      env:
        ROLE: \${{ inputs.role }}
        IMAGES: \${{ inputs.images }}
        MODE: \${{ inputs.mode }}
      run: |
        echo "$ROLE $MODE"

    - name: Second
      uses: owner/action@0123456789012345678901234567890123456789 # v1
      with:
        role-to-assume: \${{ inputs.role }}
`;

const CALLER = `jobs:
  deploy:
    steps:
      - name: Before
        run: echo before

      - name: Call the fixture
        id: smoke
        if: \${{ steps.before.outcome == 'failure' }}
        continue-on-error: true
        uses: ./.github/actions/fixture
        env:
          # 설명
          TOKEN: \${{ secrets.TOKEN }}
        with:
          role: \${{ secrets.ROLE_ARN }}
          images: |
            api . --file a/Dockerfile --target runtime
            web b --build-arg X=1
    outputs:
      summary: \${{ steps.smoke.outputs.summary }}
`;

function withFixture(action, run) {
  const root = mkdtempSync(join(tmpdir(), 'cd-workflow-text-'));
  try {
    mkdirSync(join(root, '.github/actions/fixture'), { recursive: true });
    writeFileSync(join(root, '.github/actions/fixture/action.yml'), action);
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('a local composite action call expands into the action steps with the caller values and conditions', () => {
  const text = withFixture(FIXTURE_ACTION, (root) => expandActions(CALLER, root));
  assert.doesNotMatch(text, /uses: \.\/\.github\/actions|Call the fixture/u);
  const list = steps(text);
  assert.deepEqual(
    list.map(({ name }) => name),
    ['Before', 'First', 'Second'],
  );
  const [, first, second] = list;
  for (const step of [first, second]) {
    assert.match(step.body, /^ {8}if: \$\{\{ steps\.before\.outcome == 'failure' \}\}$/mu);
    assert.match(step.body, /^ {8}continue-on-error: true$/mu);
    assert.equal(
      stepEnv(step.body).TOKEN,
      '${{ secrets.TOKEN }}',
      'the caller env reaches each step',
    );
  }
  const env = stepEnv(first.body);
  assert.equal(env.ROLE, '${{ secrets.ROLE_ARN }}');
  assert.equal(env.MODE, 'serving', 'an input the caller leaves out takes the action default');
  assert.deepEqual(
    buildImages(env.IMAGES).map(({ name, context, file, target, buildArgs }) => [
      name,
      context,
      file,
      target,
      buildArgs,
    ]),
    [
      ['api', '.', 'a/Dockerfile', 'runtime', []],
      ['web', 'b', undefined, undefined, ['X=1']],
    ],
  );
  assert.equal(runScript(first.body).trim(), 'echo "$ROLE $MODE"');
  assert.match(second.body, /^ {10}role-to-assume: \$\{\{ secrets\.ROLE_ARN \}\}$/mu);
  assert.match(first.body, /^ {8}id: smoke$/mu, 'the caller id stays on the action step');
});

test('the expansion refuses an input, an id or an output the action does not have', () => {
  const refuse = (action, caller, pattern) =>
    assert.throws(() => withFixture(action, (root) => expandActions(caller, root)), pattern);
  refuse(
    FIXTURE_ACTION,
    CALLER.replace('          role: ', '          rolle: '),
    /no input rolle/u,
  );
  refuse(
    FIXTURE_ACTION,
    CALLER.replace('          role: ${{ secrets.ROLE_ARN }}\n', ''),
    /needs role/u,
  );
  refuse(
    FIXTURE_ACTION,
    CALLER.replace('        id: smoke\n', '        id: probe\n'),
    /caller id probe/u,
  );
  refuse(
    FIXTURE_ACTION,
    CALLER.replace('steps.smoke.outputs.summary }}\n', 'steps.smoke.outputs.verdict }}\n'),
    /reads output verdict the action does not declare/u,
  );
  refuse(
    FIXTURE_ACTION.replace('      id: smoke\n', '      id: smoke\n      if: ${{ always() }}\n'),
    CALLER,
    /has its own if/u,
  );
});

test('pairs read the digest list of a composite input with the workflow expressions in it', () => {
  assert.deepEqual(
    pairs(
      'api=${{ steps.request.outputs.api_digest }} api-migrate=sha256:abc observability-config=',
    ),
    [
      ['api', '${{ steps.request.outputs.api_digest }}'],
      ['api-migrate', 'sha256:abc'],
      ['observability-config', ''],
    ],
  );
});

const CD_ACTIONS = readdirSync(resolve(repoRoot, '.github/actions'))
  .filter((name) => name.startsWith('cd-'))
  .map((name) => `.github/actions/${name}`)
  .sort();
const CD_WORKFLOWS = ['api-cd.yml', 'web-cd.yml', 'backoffice-cd.yml'].map(
  (name) => `.github/workflows/${name}`,
);

test('every CD common step action is a composite of bash run steps that read their inputs only through env', () => {
  assert.ok(CD_ACTIONS.length > 0);
  for (const directory of CD_ACTIONS) {
    const text = read(`${directory}/action.yml`);
    const { steps: lines } = readAction(repoRoot, directory);
    for (const step of lines
      .join('\n')
      .split(/^(?= {4}- name: )/mu)
      .slice(1)) {
      const name = /^ {4}- name: (.+)$/mu.exec(step)[1];
      if (!/^ {6}run: /mu.test(step)) continue;
      assert.match(
        step,
        /^ {6}shell: bash$/mu,
        `${directory}: ${name} runs with bash -eo pipefail`,
      );
      const run = step.slice(step.search(/^ {6}run: /mu));
      assert.doesNotMatch(run, /\$\{\{/u, `${directory}: ${name} reads an input only through env`);
    }
    assert.doesNotMatch(
      text,
      /\$\{\{\s*secrets\./u,
      `${directory}: a composite action has no secrets context`,
    );
  }
});

test('the push and SBOM actions declare one output for every image of every deploy stage', () => {
  const images = Object.values(STAGES).flatMap((stage) => stage.images);
  for (const [directory, suffix] of [
    ['.github/actions/cd-oci-push', 'digest'],
    ['.github/actions/cd-confirm-sbom', 'sbom'],
  ])
    assert.deepEqual(
      [...readAction(repoRoot, directory).outputs].sort(),
      images.map((name) => `${name.replaceAll('-', '_')}_${suffix}`).sort(),
      directory,
    );
});

test('the CD workflows use every CD common step action and no other local action', () => {
  const used = new Set(CD_WORKFLOWS.flatMap((path) => localActions(read(path))));
  assert.deepEqual([...used].sort(), CD_ACTIONS);
  for (const path of CD_WORKFLOWS) {
    const raw = read(path);
    // local action은 checkout한 tree에서 읽으므로 그것을 부르는 job마다 앞서 checkout한다.
    for (const job of raw.split(/^(?= {2}[a-z][a-z0-9_-]*:$)/mu).slice(1)) {
      const call = job.search(/^ {8}uses: \.\/\.github\/actions\//mu);
      if (call < 0) continue;
      const checkout = job.search(/^ {8}uses: actions\/checkout@/mu);
      assert.ok(checkout >= 0 && checkout < call, `${path}: ${job.slice(2, job.indexOf(':'))}`);
    }
  }
});

// 계약 test가 job·step `if`와 concurrency group을 fixture context로 평가한다. GitHub 식처럼 `&&`가 `||`보다 먼저 묶이고 피연산자
// 값을 돌려주며, 모르는 토큰은 거부한다(조용히 다른 값을 내지 않게).
test('the expression evaluator follows GitHub precedence and operand values and refuses unknown syntax', () => {
  const context = {
    inputs: { build: true },
    github: { run_id: '7', event_name: 'push' },
    status: 'failure',
  };
  assert.equal(
    evaluate("${{ inputs.build && format('called-{0}', github.run_id) || 'host' }}", context),
    'called-7',
  );
  assert.equal(evaluate("${{ inputs.missing && 'a' || 'host' }}", context), 'host');
  assert.equal(
    evaluate("${{ !inputs.build && github.event_name == 'push' || true && false }}", context),
    false,
  );
  assert.equal(
    evaluate("${{ github.event_name == 'PUSH' }}", context),
    true,
    'string comparison ignores case',
  );
  assert.equal(evaluate('${{ !cancelled() && failure() }}', context), true);
  assert.equal(evaluate('${{ success() }}', context), false);
  assert.throws(() => evaluate('${{ inputs.a > 1 }}', context), /unsupported/u);
  assert.throws(
    () => evaluate("${{ contains(github.ref, 'main') }}", context),
    /unsupported function/u,
  );
});
