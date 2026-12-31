import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';

import {
  DISPATCH_BULLETS,
  DISPATCH_STEPS,
  dispatchSection,
  missingDispatchPhrases,
} from '../common/fixtures/knu-review-dispatch-steps.mjs';

// Loaded dynamically so a missing module fails only the test that uses it, with its own reason.
const { buildDelegation } = await import('../../../agents/codex/delegate-spec.mjs').catch(
  () => ({}),
);
const { SUBCOMMANDS = {} } = await import('../../../htyc.mjs').catch(() => ({}));

const root = resolve(import.meta.dirname, '../../../..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const SKILL_ROOT = '.agents/skills';
const SKILLS = ['knu-delegate', 'knu-review', 'knu-settle', 'knu-workflow'];
const skillPath = (name) => `${SKILL_ROOT}/${name}/SKILL.md`;
const scripts = JSON.parse(read('package.json')).scripts;

function frontmatter(text) {
  const block = /^---\n([\s\S]*?)\n---\n/u.exec(text)?.[1];
  if (block === undefined) return null;
  return Object.fromEntries(
    block.split('\n').map((line) => {
      const at = line.indexOf(':');
      return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
    }),
  );
}

// GitHub-style heading anchor, enough for the headings these skills link.
function anchor(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/gu, '-');
}

test('the repository skills are the four Parent procedures with Codex frontmatter', () => {
  assert.deepEqual(readdirSync(resolve(root, SKILL_ROOT)).sort(), SKILLS);
  for (const name of SKILLS) {
    const meta = frontmatter(read(skillPath(name)));
    assert.ok(meta, `${name}: frontmatter`);
    assert.deepEqual(Object.keys(meta).sort(), ['description', 'name'], name);
    assert.equal(meta.name, name);
    // Child roles turn these skills off; the description says so for a host that lists them anyway.
    assert.match(meta.description, /Codex Parent/u, name);
    assert.match(meta.description, /Child 역할에서는 쓰지 않습니다\.$/u, name);
  }
});

// A flag in a command span, read to its end: `--binding-out` stays one flag, never `--binding`.
const FLAG = /--[a-z]+(?:-[a-z]+)*/gu;
const flagsOf = (text) => [...text.matchAll(FLAG)].map(([flag]) => flag);

// The flags a command accepts: a CLI with subcommands lists each one's flags in its own `<subcommand>: [` or `{` entry,
// on one line or, for a longer entry, down to the line that closes it at the same indent.
function acceptedFlags(script, rest) {
  // The package alias is the dispatcher subcommand of the same name: its module and fixed argument.
  assert.equal(scripts[script], `node scripts/htyc.mjs ${script}`, `${script}: package alias`);
  const { module: file, args } = SUBCOMMANDS[script];
  // A fixed argument that is a word (`register`, `accept`) is the CLI subcommand; `--json` is not.
  const fixed = /^[a-z]+$/u.test(args[0] ?? '') ? args[0] : undefined;
  const source = read(file);
  const subcommand = fixed ?? /^ -- ([a-z]+(?:-[a-z]+)*)(?= |$)/u.exec(rest)?.[1];
  if (subcommand === undefined) return source;
  const lines = source.split('\n');
  const opening = new RegExp(`^(\\s*)'?${subcommand}'?: ([[{])`, 'u');
  const at = lines.findIndex((text) => opening.test(text));
  assert.ok(at >= 0, `${script}: subcommand ${subcommand}`);
  const [, indent, bracket] = opening.exec(lines[at]);
  const closing = `${indent}${bracket === '[' ? ']' : '}'},`;
  const end = /[\]}],$/u.test(lines[at]) ? at : lines.indexOf(closing, at);
  assert.ok(end >= at, `${script}: subcommand ${subcommand} entry end`);
  const entry = lines.slice(at, end + 1).join('\n');
  assert.ok(entry.includes("'--"), `${script}: subcommand ${subcommand} flags`);
  return entry;
}

// codex.md owns the skill call rule: package scripts, plus the repository CLIs it names in that rule.
test('skills call only package scripts and the CLIs codex.md names, with flags their command source accepts', () => {
  const callRule =
    read('docs/development/agent-workflows/adapters/codex.md')
      .replace(/\s+/gu, ' ')
      .match(/Skill은 이 문서가 안내하는 .*?만 호출하고/u)?.[0] ?? '';
  assert.ok(callRule, 'codex.md skill call rule');
  for (const name of SKILLS) {
    const text = read(skillPath(name));
    // Package aliases run as the dispatcher subcommand of the same name, from the repository root.
    const commands = [
      ...text.matchAll(
        /\(cd "\$\(git rev-parse --show-toplevel\)" && node scripts\/htyc\.mjs ([a-z]+:[a-z]+)([^`\n]*)\)/gu,
      ),
    ];
    assert.ok(commands.length > 0, `${name}: commands`);
    for (const [command, script, rest] of commands) {
      assert.ok(scripts[script], `${name}: ${script} is a package script`);
      const accepted = acceptedFlags(script, rest);
      for (const flag of flagsOf(rest))
        assert.ok(accepted.includes(`'${flag}'`), `${name}: ${command} flag ${flag}`);
    }
    // Any other dispatcher subcommand runs a repository CLI the codex.md call rule names.
    for (const [, subcommand] of text.matchAll(/`node scripts\/htyc\.mjs ([a-z]+:[a-z-]+)/gu)) {
      if (scripts[subcommand]) continue;
      const file = SUBCOMMANDS[subcommand]?.module;
      assert.ok(
        file && callRule.includes(`\`${file}\``),
        `${name}: ${subcommand} is not in the codex.md call rule`,
      );
    }
    assert.doesNotMatch(text, /`node scripts\/agents\//u, `${name}: direct module call`);
  }
});

// codex.md step 6: compare and run independent QA first, then accept; an accepted child gets no followup.
test('settling compares the result and runs independent QA before it accepts', () => {
  const steps = read(skillPath('knu-settle')).split(/\n(?=\d+\. )/u);
  const at = (pattern) => steps.findIndex((step) => pattern.test(step));
  const accept = at(/codex:accept/u);
  for (const before of [/codex:completion/u, /oracle/u, /\$knu-review/u])
    assert.ok(at(before) >= 0 && at(before) < accept, `knu-settle: ${before} before codex:accept`);
  const entry = read('docs/development/agent-workflows/adapters/codex.md');
  assert.ok(
    entry.indexOf('oracle/회귀·독립 결과를 대조') <
      entry.indexOf('node scripts/htyc.mjs codex:accept'),
    'codex.md: the comparison comes before node scripts/htyc.mjs codex:accept',
  );
});

// The review entry takes code review requests and picks criteria from the changed paths with the shared selection CLI
// (the Claude entry's rule source), recording each review's choice. A host's own review (built-in /review, Codex Ultra
// or fork children) is an advisory opinion; the evidence is the registered reviewer child's observation only. The hook
// denies a follow-up or message to a reviewer (review-child), so a further question is a new round.
test('knu-review is the code review entry with automatic criteria and advisory host reviews', () => {
  const review = read(skillPath('knu-review'));
  const { description } = frontmatter(review);
  for (const phrase of ['code review', '리뷰해줘']) assert.ok(description.includes(phrase), phrase);
  const flat = review.replace(/\s+/gu, ' ');
  for (const host of ['`/review`', 'Codex Ultra', 'fork'])
    assert.ok(flat.includes(host), `host review: ${host}`);
  assert.ok(flat.includes('보조 의견'), 'host review results are advisory');
  assert.ok(
    flat.includes('등록·spawn한 reviewer child의 관측'),
    'evidence is the registered reviewer',
  );
  assert.ok(flat.includes('review-criteria/README.md#자동-선택'), 'the selection rule source');
  assert.ok(flat.includes('<reviewId>.criteria.json'), 'names the selection record');
  assert.ok(flat.includes('--criteria'), 'names the override');
  assert.ok(flat.includes('`review-child`'), 'a reviewer takes no follow-up');
  // One command selects the criteria, collects the context inputs and registers; its flags are the delegate CLI's.
  const [run] = [
    ...review.matchAll(
      /`\(cd "\$\(git rev-parse --show-toplevel\)" && node scripts\/htyc\.mjs codex:delegate( -- review-run [^`]*)\)`/gu,
    ),
  ];
  assert.ok(run, 'the review-run command');
  for (const flag of ['--lanes', '--token', '--round', '--paths', '--out'])
    assert.ok(flagsOf(run[1]).includes(flag), `review-run command gives ${flag}`);
  assert.deepEqual(flagsOf(' --binding-out a --lifecycle-out b -- p'), [
    '--binding-out',
    '--lifecycle-out',
  ]);
  const accepted = acceptedFlags('codex:delegate', run[1]);
  for (const flag of ['--criteria', '--lifecycle-draft']) {
    assert.ok(accepted.includes(`'${flag}'`), `review-run accepts ${flag}`);
    assert.ok(flat.includes(`\`${flag} `), `the skill names ${flag}`);
  }
  // The shared selection and context input modules do the work, as in the Claude entry.
  const delegate = read('scripts/agents/codex/delegate-spec.mjs');
  for (const module of ['review-criteria-selection.mjs', 'review-context-inputs.mjs'])
    assert.ok(delegate.includes(`'../common/${module}'`), `review-run imports ${module}`);
  assert.ok(
    flat.includes('`spawn-arguments.json`의 내용(`review-run.json`의 `spawnArguments`)을 그대로'),
    'spawn arguments come from the review-run output',
  );
  for (const path of [
    'docs/development/agent-workflows/adapters/codex-native-registry.md',
    'docs/development/agent-workflows/adapters/codex-delegation.md',
  ])
    assert.ok(read(path).includes('`review-child`'), `${path}: review-child`);
});

// F5: review-run saves the context input record and its two extracts under the session directory (step 2 names them),
// step 3 puts every `inputs[].path` in the reviewer read scope, and each input kind the module emits is named by both
// host documents (this skill's step 2 and the Claude same-host-review input paragraph).
const SESSION_DIR = '.artifacts/state/codex-native/<sessionId>/';
// What each host document names for an input kind; a kind the module adds without a row here fails the test.
const KIND_TEXT = {
  intent: 'intent',
  decision: '결정 기록',
  policy: '정책 문서',
  'binding-values': '<reviewId>.binding.md',
  'lifecycle-draft': '<reviewId>.lifecycle.md',
};
test('knu-review saves the context inputs and both extracts and reads every input path, as the Claude entry does', async () => {
  const { REVIEW_CONTEXT_KINDS } = await import(`../../../agents/common/review-context-inputs.mjs`);
  assert.ok(
    Array.isArray(REVIEW_CONTEXT_KINDS),
    'review-context-inputs export REVIEW_CONTEXT_KINDS',
  );
  const steps = read(skillPath('knu-review')).split(/\n(?=\d+\. )/u);
  const flat = (step) => step.replace(/\s+/gu, ' ');
  const step1 = flat(steps.find((step) => step.startsWith('1. ')) ?? '');
  const step2 = flat(steps.find((step) => step.startsWith('2. ')) ?? '');
  const step3 = flat(steps.find((step) => step.startsWith('3. ')) ?? '');
  assert.ok(step1.includes('`--lifecycle-draft <경로>`'), 'step 1 gives the draft to review-run');
  // review-run writes each record where the skill says: the suffixes are the delegate CLI's.
  const delegate = read('scripts/agents/codex/delegate-spec.mjs');
  for (const suffix of ['.criteria.json', '.context.json', '.binding.md', '.lifecycle.md']) {
    assert.ok(delegate.includes(`record('${suffix}')`), `review-run writes <reviewId>${suffix}`);
    assert.ok(
      step2.includes(`${SESSION_DIR}<reviewId>${suffix}`),
      `step 2 names <reviewId>${suffix}`,
    );
  }
  assert.ok(
    step3.includes('`inputs[].path`를 읽기 범위에 넣고'),
    'step 3 puts every inputs[].path in the read scope',
  );
  const sameHost = read('docs/development/agent-workflows/adapters/claude-same-host-review.md');
  const inputParagraph = flat(
    sameHost.split('\n\n').find((paragraph) => paragraph.startsWith('리뷰어 입력은')) ?? '',
  );
  for (const kind of REVIEW_CONTEXT_KINDS) {
    assert.ok(KIND_TEXT[kind], `no host document text for input kind ${kind}`);
    assert.ok(step2.includes(KIND_TEXT[kind]), `Codex knu-review step 2 names ${kind}`);
    assert.ok(
      inputParagraph.includes(KIND_TEXT[kind]),
      `same-host-review input paragraph names ${kind}`,
    );
  }
});

test('knu-review step 3 points the plan review grade and the second-round delta at their rule documents', () => {
  const steps = read(skillPath('knu-review')).split(/\n(?=\d+\. )/u);
  const step3 = (steps.find((step) => step.startsWith('3. ')) ?? '').replace(/\s+/gu, ' ');
  for (const phrase of [
    'session-continuity.md#계획-초안-staging과-promote',
    'qa.md#리뷰-회차',
    '계획 리뷰 등급',
    '2회차부터 delta',
    '전 범위',
  ])
    assert.ok(step3.includes(phrase), `plan review grade: Codex step 3 ${phrase}`);
});

test('skills link the single source documents, and every link resolves', () => {
  for (const name of SKILLS) {
    const path = skillPath(name);
    const text = read(path);
    const links = [...text.matchAll(/\]\(([^)#\s]+)(?:#([^)\s]+))?\)/gu)];
    assert.ok(
      links.some(([, target]) => target.includes('docs/development/agent-workflows/')),
      `${name}: links its rule source`,
    );
    for (const [, target, fragment] of links) {
      const file = resolve(root, dirname(path), target);
      assert.ok(existsSync(file), `${name}: ${target}`);
      if (fragment === undefined) continue;
      const headings = [...readFileSync(file, 'utf8').matchAll(/^#+ (.+)$/gmu)].map(([, h]) =>
        anchor(h),
      );
      assert.ok(headings.includes(fragment), `${name}: ${target}#${fragment}`);
    }
  }
});

// The routing table rows whose owner cell links a repository skill, and that skill.
const ROUTED_SKILLS = {
  진입: 'knu-workflow',
  'delegate: 분석·공식 근거': 'knu-delegate',
  review: 'knu-review',
  'settle·merge·evidence': 'knu-settle',
};

test('the Codex entry table links each repeated procedure row to its skill', () => {
  const entry = read('docs/development/agent-workflows/adapters/codex.md');
  const start = entry.indexOf('\n## Workflow 단계와 native owner\n');
  assert.ok(start >= 0, 'Codex entry needs the workflow stage table');
  const rows = entry
    .slice(start + 1, entry.indexOf('\n## ', start + 1))
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .replace(/^\||\|$/gu, '')
        .split('|')
        .map((cell) => cell.trim()),
    );
  for (const [stage, name] of Object.entries(ROUTED_SKILLS)) {
    const row = rows.find(([cell]) => cell === stage);
    assert.ok(row, `${stage} row in the Codex entry table`);
    assert.ok(
      row[1].includes(`[\`$${name}\`](../../../../${skillPath(name)})`),
      `${stage} owner links $${name}`,
    );
  }
  assert.deepEqual(Object.values(ROUTED_SKILLS).sort(), [...SKILLS].sort());
  assert.match(entry, /repository skill\(`\.agents\/skills`\)로 호출합니다/u);
});

test('the delegation template is a spec the delegate CLI accepts', () => {
  const block = /```json\n([\s\S]*?)\n```/u.exec(read(skillPath('knu-delegate')))?.[1];
  assert.ok(block, 'knu-delegate needs a json template');
  const spec = JSON.parse(block);
  assert.match(spec.dispatchToken, /^<.+>$/u, 'the token is a placeholder the Parent replaces');
  const out = buildDelegation({ ...spec, dispatchToken: 'tmpl1234' }, { root });
  assert.equal(out.dispatches.length, spec.lanes.length);
  // The evidence kinds the skill lists are the context pack's, read from its source.
  const kinds = /const EVIDENCE_KINDS = new Set\(\[([\s\S]*?)\]\);/u
    .exec(read('scripts/agents/common/domain-guide-registry.mjs'))?.[1]
    .match(/'[^']+'/gu)
    .map((kind) => kind.slice(1, -1));
  const listed = /`repositoryEvidence\[\]\.kind`는 ([\s\S]*?) 중 하나입니다/u
    .exec(read(skillPath('knu-delegate')))?.[1]
    .match(/`[^`]+`/gu)
    .map((kind) => kind.slice(1, -1));
  assert.deepEqual(listed, kinds);
  // The XHigh signals the skill names are the routing ones.
  assert.match(
    read('scripts/agents/codex/routing-policy.mjs'),
    /const DIRECT_XHIGH_DOMAIN_PREDICATES = /u,
  );
  assert.match(read(skillPath('knu-delegate')), /`DIRECT_XHIGH_DOMAIN_PREDICATES`/u);
  // Child roles disable every repository skill (the role contract test pins the table form).
  for (const file of readdirSync(resolve(root, '.codex/agents')))
    for (const name of SKILLS)
      assert.ok(
        read(`.codex/agents/${file}`).includes(`path = "../../${skillPath(name)}"`),
        `${file}: ${name}`,
      );
});

// P6 ② RED 8 and Owner 2026-11-21 1.2·1.3: the Codex settle skill keeps the disposition record file in the Claude
// format and states the same rules in the same words; the review skill points at the Codex same-host review reference.
test('the Codex settle skill keeps the disposition record file and its rules (P6 ② RED 8)', () => {
  const text = read(skillPath('knu-settle')).replace(/\s+/gu, ' ');
  for (const [pattern, label] of [
    [/`r<N>-adjudication\.json`\(`review-adjudication\/v1`/u, 'disposition record file'],
    [/재현되면 고친 뒤 `fixed`와 `fixRef`/u, 'fixed only after the fix, with its fixRef'],
    [/고치기 전에는 `fixed`를 쓰지 않습니다/u, 'no fixed before the fix'],
    [
      /처분 기록 `subject`는 회차와 무관한 변경 이름이고 같은 변경의 모든 회차가 같은 문자열을 씁니다/u,
      'one subject name for every round',
    ],
    [/2회차부터 finding마다 `origin`\(`fix-induced`·`previously-missed`·`re-raised`\)/u, 'origin'],
    [/rebase·squash로 SHA가 바뀌면 앞 회차 기록은 그대로 두고/u, 'rebase'],
    [
      /`sameTypeLocations`는 모두 고치거나 고치지 않은 위치를 그 finding 처분 `reason`에 남깁니다/u,
      'same type',
    ],
    [/`parent-checked`/u, 'parent-checked'],
    [/`pre-existing`/u, 'pre-existing'],
  ])
    assert.match(text, pattern, label);
  assert.ok(
    !text.includes('처분 기록 파일이 없습니다'),
    'older wording: no disposition record file',
  );
  assert.match(
    read(skillPath('knu-review')),
    /\]\(\.\.\/\.\.\/\.\.\/docs\/development\/agent-workflows\/adapters\/codex-same-host-review\.md(?:#[^)]*)?\)/u,
    'knu-review points at the Codex same-host review reference',
  );
});

// Review 1 m1-F2·m1-F6: the Codex settle skill names the 40-character commit SHA and the check at writing time, which
// lives in the Codex same-host review reference (a Codex skill calls only the listed scripts, codex.md).
test('the Codex settle skill names the 40-character SHA and the check at writing time', () => {
  const text = read(skillPath('knu-settle')).replace(/\s+/gu, ' ');
  assert.match(text, /`fixRef`\(수정 commit의 40자 SHA/u, 'fixRef 40-character SHA');
  assert.match(
    text,
    /작성한 처분 기록은 \[작성 때 검사\]\(\.\.\/\.\.\/\.\.\/docs\/development\/agent-workflows\/adapters\/codex-same-host-review\.md#처분-기록과-ledger\)가 exit 0인지 확인합니다/u,
    'check at writing time',
  );
});

// P6 ③ RED 4·6: the Codex skill carries the dispatch steps the Claude skill does, under the same names in the same
// order and with the same sentences, before the spawn.
test('both knu-review skills carry the same dispatch steps in the same order (P6 ③ RED 4·6)', () => {
  const codex = dispatchSection(read(skillPath('knu-review')));
  const claude = dispatchSection(read('.claude/skills/knu-review/SKILL.md'));
  assert.ok(codex, 'Codex knu-review has the Dispatch 전 단계 section');
  assert.ok(claude, 'Claude knu-review has the Dispatch 전 단계 section');
  const names = (section) => ({
    bullets: section.bullets.map(({ name }) => name),
    steps: section.steps.map(({ name }) => name),
  });
  assert.deepEqual(names(codex), names(claude), 'same names in the same order');
  assert.deepEqual(names(codex), { bullets: DISPATCH_BULLETS, steps: DISPATCH_STEPS });
  assert.deepEqual(missingDispatchPhrases(codex), [], 'Codex sentences');
  assert.deepEqual(missingDispatchPhrases(claude), [], 'Claude sentences');
  // Codex has no helper header: the runner chooses one from the round's HEAD and changed files.
  const environment = codex.bullets.find(({ name }) => name === 'Runner 환경').text;
  for (const phrase of [
    'helper가 logHeader를 주지 않으므로',
    'HEAD와 변경 파일(새 파일 포함) 내용',
  ])
    assert.ok(environment.includes(phrase), `Codex runner header: ${phrase}`);
  // The spawn step sends the reviewer only after those steps.
  const steps = read(skillPath('knu-review')).split(/\n(?=\d+\. )/u);
  const spawn = (steps.find((step) => step.startsWith('3. ')) ?? '').replace(/\s+/gu, ' ');
  assert.ok(
    spawn.includes('[Dispatch 전 단계](#dispatch-전-단계)'),
    'step 3 points at the section',
  );
});

// P6 ③ review round 1 (m1-F1·m2-F1): the review-run paths are the subject paths of the Dispatch 전 단계 section, and
// that section runs before step 1 registers the dispatch, so a failed check or a self-consistency fix comes before it.
test('Codex review-run paths are the subject paths and the dispatch steps run before registration', () => {
  const text = read(skillPath('knu-review'));
  const steps = text.split(/\n(?=\d+\. )/u);
  const first = (steps.find((step) => step.startsWith('1. ')) ?? '').replace(/\s+/gu, ' ');
  const link = first.indexOf('[Dispatch 전 단계](#dispatch-전-단계)');
  assert.ok(link >= 0, 'step 1 points at the section');
  assert.ok(link < first.indexOf('codex:delegate -- review-run'), 'before the review-run command');
  assert.ok(first.includes('그 소비자·실행 경로'), 'step 1 paths name the consumers');
  const flat = text.replace(/\s+/gu, ' ');
  assert.ok(
    !flat.includes('리뷰 대상 경로는 lane이나 Parent가 바꾼 파일입니다.'),
    'no changed-files-only paths',
  );
  assert.ok(!flat.includes('읽기 범위(변경 파일)'), 'the read range is not changed files only');
});

// OSS-RL P5 RED 1 (L9): the Codex settle skill checks unjudged lines by source and paragraph together, as the Claude one.
test('the Codex settle skill checks unjudged lines by source and paragraph together (OSS-RL P5 RED 1)', () => {
  const text = read(skillPath('knu-settle')).replace(/\s+/gu, ' ');
  const unjudged = text.slice(text.indexOf('`unjudgedBehaviors`(판정하지 않은 동작)'));
  for (const phrase of [
    '같은 원천(같은 명령 출력·같은 기록)을 쓰는 주장',
    '같은 문단의 주장을 한 번에 대조',
    '`raised`가 하나라도 있으면 그 문단 전체를 다시 대조한 뒤 다음 회차를 요청',
    '처분 근거 log',
  ])
    assert.ok(unjudged.includes(phrase), `Codex knu-settle: ${phrase}`);
});

// OSS-RL P5 RED 8 (goal 2 (g)): Codex does not carry records forward; its direct runner check has no basis, so a carried
// record fails as carry-basis-missing.
test('the Codex runner check step says Codex does not carry records and a carried record fails (OSS-RL P5 RED 8)', () => {
  const section = dispatchSection(read(skillPath('knu-review')));
  const step = section.steps.find(({ name }) => name === 'Runner 기록 검사').text;
  assert.ok(step.includes('Codex는 이어 쓰지 않습니다'), step);
  assert.ok(step.includes('`carry-basis-missing`'), step);
});

// OSS-RL P6 RED 11: from round 4 Codex review and review-run take the quality stop table file, the settle skill builds
// it before asking the Owner, and the registry document names the registration condition.
test('the Codex skills and registry document carry the round 4 table file (OSS-RL P6 RED 11)', () => {
  const flat = (path) => read(path).replace(/\s+/gu, ' ');
  const steps = read(skillPath('knu-review')).split(/\n(?=\d+\. )/u);
  const step3 = (steps.find((step) => step.startsWith('3. ')) ?? '').replace(/\s+/gu, ' ');
  for (const phrase of [
    '4회차부터 `review-run`과 `review`에 `--stop-analysis <표 파일>`',
    'node scripts/htyc.mjs common:review-stop-analysis build',
    '`stop-analysis-required`',
  ])
    assert.ok(step3.includes(phrase), `Codex knu-review step 3: ${phrase}`);
  const settle = flat(skillPath('knu-settle'));
  assert.ok(
    settle.includes('node scripts/htyc.mjs common:review-stop-analysis build'),
    'Codex knu-settle builds the table',
  );
  assert.ok(settle.includes('`r<N-1>-stop-analysis.json`'), 'Codex knu-settle names the file');
  const registry = flat('docs/development/agent-workflows/adapters/codex-native-registry.md');
  const register = registry.slice(registry.indexOf('**등록·수락**'));
  for (const phrase of ['4회차 이상 review 등록은', '`stopAnalysis`', '`stop-analysis-stale`'])
    assert.ok(register.includes(phrase), `codex-native-registry.md 등록·수락: ${phrase}`);
  const sameHost = flat('docs/development/agent-workflows/adapters/codex-same-host-review.md');
  const rounds = sameHost.slice(sameHost.indexOf('### 회차와 후속 질문'));
  assert.ok(rounds.includes('4회차부터'), 'codex-same-host-review.md 회차');
  assert.ok(rounds.includes('`--stop-analysis`'), 'codex-same-host-review.md --stop-analysis');
});

const LATER_ROUND_PHRASES = [
  // Off the agent surface the plan holds the changed tests, and the suites are one CI row each.
  'PR의 run plan은 `reason: no-agent-surface`이고 local 목록이 바뀐 test와 `--add` test뿐입니다',
  '그 PR의 CI가 도는 suite마다 받는 곳 `ci` 공백 행이 하나 들고',
  'CI 계획 함수가 답하지 못하면 plan을 쓰지 않고 exit 1입니다',
  // The base ref the CI list is built from is fetched before every runner.
  '매 회차 runner 전에 `git fetch origin`을 합니다',
  // Round 2 and later: what runs again, how it is chosen, how the rest is recorded, and what widens it.
  '1회차에는 해당하는 것을 모두 돌고, 2회차부터는 이번 고침이 닿는 것만 다시 돕니다',
  '`node scripts/htyc.mjs common:evidence-selector ci-targets --base <직전 회차 head> --out <새 .json 파일>`',
  '이유 "직전 회차에 통과, 그 뒤 변경이 닿지 않음"',
  'Lockfile·공유 계약·`package.json`이 바뀌면 1회차 범위를, 인증·DB migration·배포 설정이 바뀌면 관련 통합 test를 다시 돌고',
  'CI가 돌지 않는 검사(mutation, evidence 재현 등)는 늘 다시 돕니다',
  // The narrowed list never enters a runner record: the check would refuse the rows outside it.
  '이 좁힌 목록은 고르는 데만 쓰고 record `outputPaths`에 넣지 않습니다',
  '`ci-target-unknown`으로 거부됩니다',
];
// The Codex runner follows the same two rules as the Claude skill: off-surface suites go to CI, later rounds are narrowed.
test('the Codex review skill leaves off-surface suites to CI and narrows later rounds (R15-7)', () => {
  const environment = dispatchSection(read(skillPath('knu-review')))
    .bullets.find(({ name }) => name === 'Runner 환경')
    .text.replace(/\s+/gu, ' ');
  assert.deepEqual(
    LATER_ROUND_PHRASES.filter((phrase) => !environment.includes(phrase)),
    [],
    'R15-7: Codex Runner 환경',
  );
  assert.ok(
    !environment.includes('은 매 회차 돌고 local 상한에 들지 않습니다'),
    'R15-7: old Codex Runner 환경 sentence',
  );
});

// OSS-RL P7 ② RED R6 (plan 3.8 "② 기본값 전환 PR contract" goals 5·8·9): the Codex runner
// follows the same run plan and runner rules, review-run takes the runner evidence and the QA packet names the summary
// file the settle step measures again.
test('the Codex review and settle skills carry the run plan and the evidence summary (P7② RED R6)', () => {
  const environment = dispatchSection(read(skillPath('knu-review')))
    .bullets.find(({ name }) => name === 'Runner 환경')
    .text.replace(/\s+/gu, ' ');
  for (const phrase of [
    '`node scripts/htyc.mjs common:evidence-selector plan --base <base sha> --out <out-dir>/run-plan.json`',
    'plan의 `gaps`를 runner evidence 최상위 `gaps[]`에 그대로 옮깁니다',
    '받는 곳이 `post-run`인 행의 test는 리뷰 중 background로 돌려 merge 전에 결과를 확인합니다',
    '두 lane이 모두 꺼진 PR은 대상 suite를 돌지 않고 run plan도 쓰지 않습니다',
    'index가 없거나 base와 다르면 `mode: full`',
    '상위 집합 suite와 그 부분 집합을 함께 돌지 않고',
    '포맷·lint는 CI와 같은 바뀐 경로 범위로 돌리며',
    '무거운 suite끼리 병렬로 돌리지 않습니다',
    '은 local 상한에 들지 않습니다',
    'local 목록이 비면 그 실행을 건너뜁니다',
  ])
    assert.ok(environment.includes(phrase), `P7② R6: Codex Runner 환경: ${phrase}`);
  // The skill names only the CLIs the codex.md call rule names (review r1 m2-F2): the formatting module is not one.
  assert.ok(
    !environment.includes('scripts/ci/lanes/check-formatting.mjs'),
    'P7② R6: Codex Runner 환경 calls the formatting module',
  );
  const review = read(skillPath('knu-review')).replace(/\s+/gu, ' ');
  for (const phrase of [
    '`--runner-evidence <runner 기록 JSON>`',
    '`review-run.json`의 `evidenceSummary`',
    '`KNU_REVIEW_EVIDENCE_SUMMARY_FILE:<path> sha256:<digest>`',
    '요약을 먼저 읽',
  ])
    assert.ok(review.includes(phrase), `P7② R6: Codex knu-review: ${phrase}`);
  const settle = read(skillPath('knu-settle')).replace(/\s+/gu, ' ');
  for (const phrase of ['`evidenceSummary`', 'sha256을 다시 재', '결과를 쓰지 않'])
    assert.ok(settle.includes(phrase), `P7② R6: Codex knu-settle: ${phrase}`);
  const reference = read(
    'docs/development/agent-workflows/adapters/codex-same-host-review.md',
  ).replace(/\s+/gu, ' ');
  for (const phrase of [
    '`--runner-evidence <runner 기록 JSON>`',
    '`evidence-summary.json`',
    '`evidenceSummary`',
    '`spawn-arguments.json`은 spawn 도구 입력 다섯 key 그대로',
  ])
    assert.ok(reference.includes(phrase), `P7② R6: codex-same-host-review: ${phrase}`);
  // Tracked documents state the present boundary, not plan phases or registry rows (review r1 m1-F2·m2-F3).
  for (const [name, text] of [
    ['codex-same-host-review', reference],
    ['Codex knu-settle', settle],
  ])
    for (const id of ['OSS-CORE P1', '등록부 S40'])
      assert.ok(!text.includes(id), `P7② R6: ${name} names ${id}`);
});

// OSS-RL P8 8b R8b-4·R8b-5: the Codex runner names the receivers of a gaps row, calls the bundle commands and names the
// kinds the log check gives.
test('the Codex review skill names the receivers and calls the runner, stability and watch commands (R8b-4, R8b-5)', () => {
  const section = dispatchSection(read(skillPath('knu-review')));
  const environment = section.bullets
    .find(({ name }) => name === 'Runner 환경')
    .text.replace(/\s+/gu, ' ');
  for (const phrase of [
    '받는 곳 `ci`·`post-run`·`post-merge`·`none`',
    '`node scripts/htyc.mjs common:review-runner --spec <JSON> --header "<logHeader>" --out <회차 새 디렉터리>`',
    '`node scripts/htyc.mjs common:dispatch-stability --board <조율 기록> --checkout <checkout 이름> --out <새 파일>`',
    '`node scripts/htyc.mjs common:review-watch --out <새 파일> --seconds <상한> <읽기 범위 파일...>`',
  ])
    assert.ok(environment.includes(phrase), `R8b-5: Codex Runner 환경: ${phrase}`);
  const check = section.steps
    .find(({ name }) => name === 'Runner 기록 검사')
    .text.replace(/\s+/gu, ' ');
  for (const kind of ['`failure-line-with-exit-0`', '`gap-receiver-unknown`'])
    assert.ok(check.includes(kind), `R8b-5: Codex Runner 기록 검사: ${kind}`);
  // The codex.md call rule holds the new commands beside the CLIs the skill also runs apart from `review-run`.
  const rule = read('docs/development/agent-workflows/adapters/codex.md')
    .replace(/\s+/gu, ' ')
    .match(/Skill은 이 문서가 안내하는 .*?만 호출하고/u)?.[0];
  for (const module of [
    'review-criteria-selection',
    'review-context-inputs',
    'review-runner',
    'dispatch-stability',
    'review-watch',
  ])
    assert.ok(
      rule?.includes(`\`scripts/agents/common/${module}.mjs\``),
      `R8b-5: codex.md call rule: ${module}`,
    );
});

// OSS-RL P7 ③a RED R7 (plan 3.8 "③a agent harness CI 하위 선택 PR contract" goals 3·4): the Codex runner takes the base
// index with `fetch`, the run plan resolves the merge-base and lists the closed unaffected tests, which are no gap rows.
test('the Codex review skill takes the CI index and lists the closed unaffected tests (P7③a RED R7)', () => {
  const environment = dispatchSection(read(skillPath('knu-review')))
    .bullets.find(({ name }) => name === 'Runner 환경')
    .text.replace(/\s+/gu, ' ');
  for (const phrase of [
    '`--base`를 HEAD와의 merge-base로 풀어',
    '`node scripts/htyc.mjs common:evidence-selector fetch --base <base sha>`',
    '받지 못하면 그 회차는 `mode: full`입니다',
    '`index` 하위 명령은 남지만 plan은 CI가 만든 index만 읽습니다',
    // #1153: the closed list file has no header line, so it is no output of the record.
    '그 `outputPaths`에는 plan이 쓴 파일 가운데 run plan 파일만 둡니다',
    '닫힌 미영향 목록은 run plan의 `closedUnaffected`를 근거로 삼습니다',
    'run plan `closedUnaffected`)는 공백 행이 아니고 수락 전 확인이 없습니다',
  ])
    assert.ok(environment.includes(phrase), `P7③a R7: Codex Runner 환경: ${phrase}`);
  for (const old of [
    '`node scripts/htyc.mjs common:evidence-selector index --base <base sha>`를 한 판 돌립니다',
    '1회차 리뷰를 기다리는 동안',
    '2회차부터 그 index로 고릅니다',
    '닫힌 미영향 목록 파일',
    'run-plan.closed.txt',
  ])
    assert.ok(!environment.includes(old), `P7③a R7: old Codex Runner 환경 sentence: ${old}`);
});
