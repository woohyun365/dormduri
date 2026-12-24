import { existsSync, mkdtempSync, mkdirSync, realpathSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// The effort each tracked role file declares; fixture roles mirror it so registration binds it.
export const ROLE_EFFORT = {
  knu_explorer: 'high',
  knu_explorer_xhigh: 'xhigh',
  knu_researcher: 'high',
  knu_reviewer: 'xhigh',
};
// `model` is the model ID the role file names, as the tracked knu_reviewer does; without it the role names none.
export function writeRole(root, role, tools, body = 'Bounded fixture role.', model = undefined) {
  const pin = model === undefined ? '' : `model: ${model}\n`;
  writeFileSync(
    join(root, '.claude/agents', `${role}.md`),
    `---\nname: ${role}\ntools: ${tools}\n${pin}effort: ${ROLE_EFFORT[role]}\n---\n${body}\n`,
  );
}
// Writes a finished child transcript where Claude Code keeps it: beside the parent session
// transcript, under <session>/subagents/. Returns the parent transcript path a hook event names.
// Each `tools` entry ({ name, input }) adds a tool call and its successful result before the answer; `denial` (a hook
// deny reason) makes the result the error Claude Code writes for a PreToolUse deny (`parts: true` writes that error as
// text parts), and `result: null` leaves it out. A REPL call lists the calls its script made in `inner` (same entry
// shape), written as the virtual rows Claude Code binds to it with `ranByToolUseId`. `virtual: true` writes a virtual
// row outside a REPL call (`ranBy` names the call it claims), and `hidden` fills the row's hostHiddenToolUseIds. An entry
// with its own `model` or `effort` (null: no effort field) is a row the child wrote on that model, and `cwd` is the
// directory the row names. `row` ({ type, content }) is written as it is.
export function writeChildTranscript(
  root,
  { sessionId, agentId, prompt, model, effort, text = 'done', tools = [] },
) {
  const base = join(realpathSync(root), '.artifacts/transcripts');
  mkdirSync(join(base, sessionId, 'subagents'), { recursive: true });
  const parentPath = join(base, `${sessionId}.jsonl`);
  if (!existsSync(parentPath)) writeFileSync(parentPath, '');
  const row = (type, message, extra = {}) =>
    JSON.stringify({ type, sessionId, agentId, ...extra, message });
  const efforts = effort === undefined ? {} : { effort };
  const callRows = (entry, id, ranBy) => {
    if (entry.row) return [row(entry.row.type, { model, content: entry.row.content })];
    const { name, input, denial, parts, result = 'ok', inner = [], hidden } = entry;
    const virtual = entry.virtual === true || ranBy !== undefined;
    const bound = ranBy ?? entry.ranBy;
    const marks = {
      ...(virtual ? { isVirtual: true } : {}),
      ...(bound === undefined ? {} : { ranByToolUseId: bound }),
    };
    return [
      row(
        'assistant',
        {
          model: virtual ? '<synthetic>' : (entry.model ?? model),
          content: [{ type: 'tool_use', id, name, input }],
        },
        {
          ...(virtual || entry.effort === null
            ? {}
            : entry.effort === undefined
              ? efforts
              : { effort: entry.effort }),
          ...marks,
          ...(entry.cwd === undefined ? {} : { cwd: entry.cwd }),
          ...(hidden === undefined ? {} : { hostHiddenToolUseIds: hidden }),
        },
      ),
      ...inner.flatMap((call, n) => callRows(call, `repl_${id}_${n}`, id)),
      ...(result === null
        ? []
        : [
            row(
              'user',
              {
                content: [
                  denial === undefined
                    ? { type: 'tool_result', tool_use_id: id, content: result }
                    : {
                        type: 'tool_result',
                        tool_use_id: id,
                        is_error: true,
                        content: parts
                          ? [{ type: 'text', text: `PreToolUse:${name} hook error: ${denial}` }]
                          : `PreToolUse:${name} hook error: ${denial}`,
                      },
                ],
              },
              marks,
            ),
          ]),
    ];
  };
  const calls = tools.flatMap((entry, index) => callRows(entry, `toolu_${index}`));
  writeFileSync(
    join(base, sessionId, 'subagents', `agent-${agentId}.jsonl`),
    [
      row('user', { content: prompt }),
      ...calls,
      row('assistant', { model, content: [{ type: 'text', text }] }, efforts),
    ].join('\n') + '\n',
  );
  return parentPath;
}
export function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'native-session-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.claude/agents'), { recursive: true });
  writeRole(root, 'knu_explorer', 'Read, Grep, Glob', 'Read only.');
  writeRole(root, 'knu_explorer_xhigh', 'Read, Grep, Glob', 'Read only.');
  writeFileSync(join(root, 'sample.txt'), 'oracle');
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' });
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'initial');
  const head = git('rev-parse', 'HEAD').trim();
  const now = Date.now();
  const input = {
    root,
    request: 'sample.txt 내용을 분석해줘.',
    mode: 'fresh',
    currentSnapshot: {
      baseSHA: head,
      headSHA: head,
      dirtyDiffDigest: null,
      untrackedInputDigests: [],
    },
    directAssignment: {
      owner: 'explorer',
      dispatchId: 'native-1',
      acceptance: ['oracle returned'],
      writeOwnership: [],
    },
    reviewDisposition: {
      required: false,
      reason: 'bounded synthetic extraction independently checked by oracle',
    },
    nativeRequest: {
      profileId: 'bounded-extraction',
      selectedBy: 'lead',
      selectionBasisRef: 'test-case',
      issuedAt: new Date(now - 1000).toISOString(),
      expiresAt: new Date(now + 60000).toISOString(),
      task: {
        taskId: 'task-1',
        kind: 'extract',
        impactRisk: 'low',
        complexity: 'bounded',
        uncertainty: 'resolved',
        role: 'knu_explorer_xhigh',
        allowedTools: ['Read', 'Grep', 'Glob'],
        readScope: ['sample.txt'],
        writeScope: [],
        writeOwner: null,
        childValue: 'independent-extraction',
        independent: true,
        knownGaps: [],
        facts: [
          'source-bound',
          'fixed-input',
          'single-step',
          'output-schema',
          'acceptance',
          'independent-check',
        ].map((key) => ({ key, sourceRef: 'test-case', confidence: 'high' })),
      },
    },
  };
  const options = {
    prompt: 'Read sample.txt only.',
    expectedResolvedModel: 'claude-haiku-4-5-20251001',
    cliVersion: '2.1.283',
  };
  return { root, input, options };
}
