import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../../../..');
const ADAPTERS = 'docs/development/agent-workflows/adapters/';
const ENTRY = `${ADAPTERS}codex.md`;
const ENTRY_BUDGET = 24_000;
// Agent documents that may link the Codex adapter. This suite does not list the tracked tree, so it reads these two
// directories only; agent-document-graph resolves every link and anchor under docs/development, and the runner sweeps
// the whole tree for links to moved anchors.
const LINKING_DIRECTORIES = ['docs/development/agent-workflows', 'docs/evidence/agent-workflows'];
// Each reference owns the headings moved out of the entry; the entry keeps the routine headings. Moved headings keep
// their wording so inbound anchors only change the file name.
const REFERENCES = {
  'codex-effort-routing.md': ['## Effort routing 세부'],
  'codex-model-profiles.md': [
    '## Quality-gated model advice',
    '## Central profile migration boundary',
    '## Task model configuration and fresh loading',
    '## Suspension and Astra-only rollback',
  ],
  'codex-native-registry.md': [
    '## Subagent hook guardrail과 완료 관측',
    '## Codex/OMX permission mechanism',
  ],
  'codex-diagnostics.md': [
    '## Diagnostic contract',
    '### Identity and freshness',
    '### Bounded reads and failure handling',
  ],
  'codex-qualification.md': [
    '## Cross-host direct CLI reviewer (static boundary)',
    '## Native live pilot',
  ],
};
// Child own-turn model/effort a live receipt observed for each candidate row's roles (codex-cli version). The
// observation column records evidence only; routine status stays with the profile decision.
const OBSERVED = {
  extract: ['`knu_explorer_xhigh`', '`gpt-6-luna`/xhigh', '0.160.0'],
  'standard-read': [
    '`knu_explorer`',
    '`gpt-6.1-sol`/high',
    '0.160.0',
    '0.162.0',
    '`knu_researcher` 미관측',
  ],
  'elevated-read': ['미관측'],
};
const KEPT = [
  '## 구조',
  '## Reference 문서',
  '## Repository workflow entry',
  '## Reasoning effort routing',
  '### Parent-high 운영과 quality stop',
  '## Routine task-model operation',
  '## Skill과 workflow routing',
  '## 사용자 질문 수단',
  '### 저장소 root와 runtime state 위치',
  '## OMX 종료 기록 경계',
];

const read = (path) => readFileSync(resolve(root, path), 'utf8');
const hasHeading = (text, heading) => text.split('\n').includes(heading);
function section(text, heading) {
  const lines = text.split('\n');
  const start = lines.indexOf(heading);
  if (start < 0) return '';
  const level = heading.indexOf(' ');
  const end = lines.findIndex(
    (line, i) => i > start && /^#{1,6} /u.test(line) && line.indexOf(' ') <= level,
  );
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
}
function reference(name) {
  const path = ADAPTERS + name;
  assert.ok(existsSync(resolve(root, path)), `${path}: missing`);
  return read(path);
}
function ownerPaths() {
  return new Set(
    JSON.parse(
      read('scripts/ci/agents/common/fixtures/workflow-document-owners.json'),
    ).documents.map((d) => d.path),
  );
}

test('the Codex entry stays within budget and links each reference, which links back and has an owner', () => {
  const entry = read(ENTRY);
  const size = Buffer.byteLength(entry);
  assert.ok(size <= ENTRY_BUDGET, `${ENTRY}: ${size} bytes > ${ENTRY_BUDGET}`);
  const owners = ownerPaths();
  const list = section(entry, '## Reference 문서');
  for (const name of Object.keys(REFERENCES)) {
    assert.ok(list.includes(`](./${name})`), `${ENTRY} Reference 문서 must link ${name}`);
    assert.ok(reference(name).includes('](./codex.md'), `${name} must link the entry`);
    assert.ok(owners.has(ADAPTERS + name), `${name} needs an owners fixture row`);
  }
  assert.match(
    list,
    /codex-qualification\.md\)[^\n]*\n?[^\n]*live pilot/u,
    'Reference 문서 must name the live pilot',
  );
});

test('the candidate profile table records each row own-turn observation without changing routine status', () => {
  const advice = section(reference('codex-model-profiles.md'), '## Quality-gated model advice');
  const rows = advice.split('\n').filter((line) => line.startsWith('|'));
  const header = rows[0]?.split('|').map((cell) => cell.trim()) ?? [];
  const column = header.indexOf('관측(own-turn)');
  assert.ok(column > 0, 'candidate table needs a 관측(own-turn) column');
  for (const [profile, tokens] of Object.entries(OBSERVED)) {
    const row = rows.find((line) => line.split('|')[1]?.trim() === `\`${profile}\``);
    assert.ok(row, `candidate table lost ${profile}`);
    const cell = row.split('|')[column].trim();
    for (const token of tokens)
      assert.ok(cell.includes(token), `${profile} observation lacks ${token}`);
    if (profile === 'elevated-read')
      assert.equal(cell, '미관측', 'elevated-read observation must stay 미관측 alone');
  }
  assert.match(
    advice,
    /관측 열은[^.]*routine 상태를 바꾸지 않/u,
    'observation column must not change routine status',
  );
});

test('the native live pilot fixes the start, the scratch home and the receipt rules', () => {
  const pilot = section(reference('codex-qualification.md'), '## Native live pilot');
  assert.ok(pilot, 'codex-qualification.md needs ## Native live pilot');
  for (const token of [
    '-m gpt-6-astra',
    '-c model_reasoning_effort="high"',
    '-s ',
    'CODEX_HOME',
    'auth.json',
    '~/.codex/config.toml',
    '~/.codex/AGENTS.md',
    'digest',
    'send-keys -l',
    'capture-pane',
    'Enter',
    '--dangerously-bypass',
    'linked worktree',
  ])
    assert.ok(pilot.includes(token), `pilot lacks ${token}`);
  for (const rule of [
    /세션 안에서[^.]*model·effort[^.]*바꾸지 않/u,
    /지시[^.]*파일/u,
    /hook 기록기[^.]*사본/u,
    /exit 값[^.]*직접/u,
    /역할 pin[^.]*Parent[^.]*다른/u,
    /trust[^.]*다시/u,
  ])
    assert.match(pilot, rule, `pilot lacks ${rule}`);
  assert.ok(pilot.includes('](./codex.md'), 'pilot section must link the entry');
});

test('the observation column names the version it stands at and who updates it', () => {
  const advice = section(reference('codex-model-profiles.md'), '## Quality-gated model advice');
  assert.match(
    advice,
    /관측 열[^.]*0\.162\.1[^.]*기준/u,
    'observation column must name its as-of version',
  );
  assert.match(
    advice,
    /Parent가[^.]*관측 열을[^.]*갱신/u,
    'observation column must name who updates it',
  );
});

const pilotBullet = (title) => {
  const pilot = section(reference('codex-qualification.md'), '## Native live pilot');
  const start = pilot.indexOf(`- **${title}**`);
  if (start < 0) return '';
  const end = pilot.indexOf('\n- **', start + 1);
  return pilot.slice(start, end < 0 ? undefined : end);
};

test('the pilot tells role effort apart only by a role pin that differs from the Parent effort', () => {
  const bullet = pilotBullet('판별 가능한 조건');
  assert.doesNotMatch(
    bullet,
    /역할 pin과 다른[^.]*spawn effort로 관측/u,
    'pilot must not offer a spawn effort route',
  );
  assert.match(
    bullet,
    /registration-mismatch/u,
    'pilot must say the spawn effort is fixed by registration',
  );
});

test('hook trust in a scratch home is approved by the Owner, not answered by the Parent', () => {
  const bullet = pilotBullet('시작 위치와 trust');
  assert.match(bullet, /trust[^.]*Owner|Owner[^.]*trust/u, 'trust re-approval must name the Owner');
});

test('the pilot receipt keeps the session hook records and marks version-bound observations', () => {
  assert.ok(
    pilotBullet('Receipt').includes('.codex/state/knu-subagent-hooks/'),
    'receipt must copy the session hook records',
  );
  assert.ok(
    pilotBullet('시작 위치와 trust').includes('0.160.0 관측'),
    'linked worktree claim must name its version',
  );
  assert.match(
    pilotBullet('별도 home'),
    /세션 시작만으로[^.]*관측/u,
    'Home write must read as an observation',
  );
});

test('Parent judgment and quality stop follow the common review rounds without a parent-adjudication split', () => {
  const parent = section(read(ENTRY), '### Parent-high 운영과 quality stop');
  assert.ok(
    parent.includes('](../qa.md#리뷰-회차)'),
    'Parent-high must link the common review rounds',
  );
  const registry = reference('codex-native-registry.md');
  assert.match(
    registry,
    /`parent-adjudication`[^.]*terminal reviewer[^.]*두지 않/u,
    'registry must record why Codex keeps no parent-adjudication split',
  );
  assert.ok(
    registry.includes('](../qa.md#리뷰-회차)'),
    'registry must link the common review rounds',
  );
});

test('moved Codex headings live only in their reference and kept headings only in the entry', () => {
  const entry = read(ENTRY);
  const texts = Object.fromEntries(Object.keys(REFERENCES).map((name) => [name, reference(name)]));
  for (const [name, headings] of Object.entries(REFERENCES))
    for (const heading of headings) {
      assert.ok(hasHeading(texts[name], heading), `${name}: ${heading}`);
      const words = heading.replace(/^#+ /u, '');
      assert.ok(
        !entry
          .split('\n')
          .some((line) => /^#{1,6} /u.test(line) && line.replace(/^#+ /u, '') === words),
        `entry still has ${heading}`,
      );
    }
  for (const heading of KEPT) {
    assert.ok(hasHeading(entry, heading), `entry lost ${heading}`);
    for (const [name, text] of Object.entries(texts))
      assert.ok(!hasHeading(text, heading), `${name} duplicates ${heading}`);
  }
});

test('no agent workflow or evidence document links a moved Codex heading through the entry', () => {
  const moved = Object.values(REFERENCES)
    .flat()
    .map((heading) =>
      heading
        .replace(/^#+ /u, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, '')
        .replace(/\s/gu, '-'),
    );
  const files = LINKING_DIRECTORIES.flatMap((dir) =>
    readdirSync(resolve(root, dir), { recursive: true })
      .filter((name) => name.endsWith('.md'))
      .map((name) => `${dir}/${name.split(sep).join('/')}`),
  );
  const stale = [];
  for (const path of files) {
    const text = read(path);
    for (const match of text.matchAll(/(?:^|[(/\s])codex\.md#([^)\s]+)/gmu))
      if (moved.includes(decodeURIComponent(match[1]))) stale.push(`${path}: codex.md#${match[1]}`);
    if (path === ENTRY)
      for (const match of text.matchAll(/\]\(#([^)\s]+)\)/gu))
        if (moved.includes(decodeURIComponent(match[1]))) stale.push(`${path}: #${match[1]}`);
  }
  assert.deepEqual(stale, []);
});

test('Default mode asks plain questions and assumes only Defer and Infer items', () => {
  const questions = section(read(ENTRY), '## 사용자 질문 수단').replace(/\s+/gu, ' ');
  assert.ok(questions, 'entry needs a 사용자 질문 수단 section');
  for (const kept of [
    'Default mode',
    'Plan mode',
    '`request_user_input`',
    '](../plan-authoring/discovery.md',
  ])
    assert.ok(questions.includes(kept), `질문 수단: ${kept}`);
  assert.match(
    questions,
    /가정으로 진행[^.]*Defer·Infer/u,
    'assumption covers Defer and Infer only',
  );
  assert.match(questions, /Escalate·Ask[^.]*묻/u, 'Escalate and Ask items are asked');
});

test('getting-started starts Codex with the native codex commands', () => {
  const text = read('docs/development/agent-workflows/getting-started.md');
  const heading = text.split('\n').find((line) => /^## Codex\b/u.test(line));
  assert.ok(heading, 'getting-started needs a Codex section');
  const codex = section(text, heading);
  const commands = [...codex.matchAll(/```bash\n([\s\S]*?)```/gu)].flatMap((block) =>
    block[1].trim().split('\n'),
  );
  assert.deepEqual(commands, [
    'codex --approve-for-me',
    `codex --sandbox workspace-write --ask-for-approval on-request -c 'approvals_reviewer="user"'`,
  ]);
});

const ROUTING = '## Workflow 단계와 native owner';
// The workflow stages in order; the Claude entry table uses the same list.
const STAGES = [
  '진입',
  'plan: 명확화',
  'plan: 계획',
  'delegate: 분석·공식 근거',
  'delegate: 구현',
  'review',
  'settle·merge·evidence',
  '재개·multi-goal',
  'E2E·회귀',
  'cleanup',
  'local memory',
  'design',
];

test('the routing section maps each workflow stage, in order, to a linked native owner', () => {
  const routing = section(read(ENTRY), ROUTING);
  assert.ok(routing, `entry needs a ${ROUTING} section`);
  const cells = (row) =>
    row
      .trim()
      .replace(/^\||\|$/gu, '')
      .split('|')
      .map((cell) => cell.trim());
  const rows = routing
    .split('\n')
    .filter((line) => line.trimStart().startsWith('|'))
    .map(cells);
  assert.ok(rows.length >= 2, 'routing table');
  for (const row of rows) assert.equal(row.length, 2, `two columns: ${row.join(' | ')}`);
  assert.ok(
    rows[1].every((cell) => /^:?-+:?$/u.test(cell)),
    'routing table separator',
  );
  const body = rows.slice(2);
  assert.deepEqual(
    body.map(([stage]) => stage),
    STAGES,
  );
  for (const [stage, owner] of body)
    assert.match(owner, /\[[^\]]+\]\([^)\s]+\)/u, `${stage}: owner link`);
});
