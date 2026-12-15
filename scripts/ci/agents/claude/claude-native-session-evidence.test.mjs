import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHILD_TRANSCRIPT_BYTE_LIMIT,
  readClaudeStoppedTranscript,
  readClaudeTranscriptEfforts,
  isClaudeCompletedNotification,
} from '../../../agents/claude/native-session-evidence.mjs';
const context = {
  sessionId: 'session',
  agentId: 'child',
  prompt: 'exact prompt',
  expectedModel: 'claude-haiku-4-5-20251001',
};
const row = (type, content) => ({
  type,
  sessionId: 'session',
  agentId: 'child',
  message: { content, ...(type === 'assistant' ? { model: context.expectedModel } : {}) },
});
const base = () => [
  row('user', 'exact prompt'),
  row('assistant', [
    { type: 'tool_use', id: 'call-1', name: 'SubagentHandback', input: { message: 'oracle' } },
  ]),
  row('user', [
    { type: 'tool_result', tool_use_id: 'call-1', is_error: false, content: 'delivered' },
  ]),
];
const encode = (rows) =>
  Buffer.from(rows.map((r, i) => JSON.stringify({ uuid: `event-${i}`, ...r })).join('\n') + '\n');
test('actual auto handback is connected in order with observed model', () =>
  assert.equal(readClaudeStoppedTranscript(encode(base()), context).content[0].text, 'oracle'));
for (const [name, mutate] of [
  ['missing call id', (r) => delete r[1].message.content[0].id],
  ['missing result id', (r) => delete r[2].message.content[0].tool_use_id],
  [
    'both ids missing',
    (r) => {
      delete r[1].message.content[0].id;
      delete r[2].message.content[0].tool_use_id;
    },
  ],
  ['result before call', (r) => r.splice(1, 2, r[2], r[1])],
  ['error', (r) => (r[2].message.content[0].is_error = true)],
  ['duplicate result', (r) => r.push(structuredClone(r[2]))],
  ['duplicate call', (r) => r.push(structuredClone(r[1]))],
  ['foreign child', (r) => (r[1].agentId = 'other')],
  ['wrong model', (r) => (r[1].message.model = 'claude-opus-4-6')],
  ['truncated call', (r) => r.pop()],
  ['wrong prompt', (r) => (r[0].message.content = 'other')],
])
  test(`rejects ${name}`, () => {
    const r = base();
    mutate(r);
    assert.throws(() => readClaudeStoppedTranscript(encode(r), context));
  });
const notification = (text) => ({ type: 'user', sessionId: 'session', message: { content: text } });
const good =
  '<task-notification>\n<task-id>child</task-id>\n<tool-use-id>call</tool-use-id>\n<status>completed</status>\n<summary>done</summary>\n</task-notification>';
const nc = { sessionId: 'session', agentId: 'child', toolUseId: 'call' };
test('only complete top-level matching task notification is completion', () => {
  assert.equal(isClaudeCompletedNotification(notification(good), nc), true);
  for (const text of [
    good.replace('</task-notification>', ''),
    good.replace('completed', 'failed').replace('done', '<status>completed</status>'),
    good
      .replace('<task-id>child</task-id>', '<task-id>other</task-id>')
      .replace('done', '<task-id>child</task-id>'),
    good.replace('done', '<status>completed</status>'),
    good.replace('<tool-use-id>call</tool-use-id>', ''),
    good.replace('call</tool-use-id>', 'foreign</tool-use-id>'),
  ])
    assert.equal(isClaudeCompletedNotification(notification(text), nc), false);
});

test('absorbed mid-turn task notification uses its delivered typed attachment, not queue intent', () => {
  const attached = {
    type: 'attachment',
    sessionId: 'session',
    session_id: 'session',
    isSidechain: false,
    attachment: { type: 'queued_command', commandMode: 'task-notification', prompt: good },
  };
  assert.equal(isClaudeCompletedNotification(attached, nc), true);
  for (const change of [
    { type: 'queue-operation', operation: 'enqueue', content: good },
    { sessionId: 'foreign' },
    { session_id: 'foreign' },
    { isSidechain: true },
    { attachment: { ...attached.attachment, type: 'prompt_snapshot' } },
    { attachment: { ...attached.attachment, commandMode: 'user' } },
    { attachment: { ...attached.attachment, prompt: good.replace('completed', 'failed') } },
  ])
    assert.equal(isClaudeCompletedNotification({ ...attached, ...change }, nc), false);
});

// The child transcript bound is one 32 MiB constant; past it a read is refused with its size, and
// below it a long transcript is still checked row by row.
const padded = (rows) => [
  rows[0],
  row('user', [{ type: 'tool_result', tool_use_id: 'pad', content: 'x'.repeat(5 * 1024 * 1024) }]),
  ...rows.slice(1),
];
test('a child transcript over the single limit is refused with its size', () => {
  assert.equal(CHILD_TRANSCRIPT_BYTE_LIMIT, 32 * 1024 * 1024);
  const over = Buffer.alloc(CHILD_TRANSCRIPT_BYTE_LIMIT + 1, 0x0a);
  assert.throws(
    () => readClaudeStoppedTranscript(over, context),
    new RegExp(
      `^TypeError: transcript byte limit: ${over.length} > ${CHILD_TRANSCRIPT_BYTE_LIMIT}$`,
      'u',
    ),
  );
  assert.deepEqual(readClaudeTranscriptEfforts(over, context), { status: 'too-large' });
  assert.equal(
    readClaudeStoppedTranscript(encode(padded(base())), context).content[0].text,
    'oracle',
  );
});
for (const [name, mutate] of [
  ['foreign session', (r) => (r[2].sessionId = 'other')],
  ['wrong model', (r) => (r[2].message.model = 'claude-opus-4-6')],
  ['wrong prompt', (r) => (r[0].message.content = 'other')],
  ['undelivered handback', (r) => r.pop()],
])
  test(`a 5 MiB transcript still rejects ${name}`, () => {
    const r = padded(base());
    mutate(r);
    assert.throws(() => readClaudeStoppedTranscript(encode(r), context));
  });

// Claude Code 2.1.347 shape: a REPL call's inner Read/Glob calls are written as assistant rows with
// model '<synthetic>' and isVirtual, their results as isVirtual user rows. Anonymized from this
// session's own transcript keys; ids and contents are made up.
const effortRow = (content, effort = 'high') => ({
  ...row('assistant', content),
  effort,
  madeBy: 'model',
});
const virtualCall = (id, name, model = '<synthetic>', extra = {}) => ({
  type: 'assistant',
  sessionId: 'session',
  agentId: 'child',
  isVirtual: true,
  isApiErrorMessage: false,
  madeBy: 'other',
  ranByToolUseId: 'repl-1',
  message: {
    model,
    role: 'assistant',
    type: 'message',
    stop_reason: 'stop_sequence',
    content: [{ type: 'tool_use', id, name, input: { file_path: '/repo/x.md' } }],
  },
  ...extra,
});
const virtualResult = (id, content = 'body') => ({
  ...row('user', [{ type: 'tool_result', tool_use_id: id, content }]),
  isVirtual: true,
});
const replShape = (inner = 33) => [
  row('user', 'exact prompt'),
  effortRow([{ type: 'tool_use', id: 'repl-1', name: 'REPL', input: { code: '…' } }]),
  ...Array.from({ length: inner }, (_, i) => [
    virtualCall(`v-${i}`, i % 2 ? 'Glob' : 'Read'),
    virtualResult(`v-${i}`),
  ]).flat(),
  row('user', [{ type: 'tool_result', tool_use_id: 'repl-1', content: 'done' }]),
  effortRow([{ type: 'text', text: 'verdict' }]),
];
test('2.1.347 REPL virtual rows settle on the model rows alone', () => {
  const r = readClaudeStoppedTranscript(encode(replShape()), context);
  assert.equal(r.content[0].text, 'verdict');
  assert.deepEqual(r.modelsUsed, [context.expectedModel]);
  assert.deepEqual(readClaudeTranscriptEfforts(encode(replShape()), context), {
    status: 'observed',
    efforts: ['high'],
    missing: false,
  });
});
test('a future angle-bracket sentinel or marked row is a harness row without a version list', () => {
  for (const change of [
    (rows) =>
      rows.splice(2, 0, { ...virtualCall('f-1', 'Read', '<harness-v9>'), isVirtual: undefined }),
    (rows) => {
      // A marked row with no model at all, not the '<synthetic>' default of virtualCall.
      const meta = { ...virtualCall('f-1', 'Read'), isVirtual: undefined, isMeta: true };
      meta.message = { ...meta.message };
      delete meta.message.model;
      rows.splice(2, 0, meta);
    },
    (rows) => rows.splice(2, 0, virtualCall('f-1', 'Read', context.expectedModel)),
  ]) {
    const rows = replShape(2);
    change(rows);
    assert.equal(readClaudeStoppedTranscript(encode(rows), context).content[0].text, 'verdict');
    assert.equal(readClaudeTranscriptEfforts(encode(rows), context).missing, false);
  }
});
test('a marked row with another real model name is still refused and named', () => {
  const rows = replShape(2);
  rows.splice(2, 0, virtualCall('f-1', 'Read', 'claude-opus-4-6'));
  assert.throws(
    () => readClaudeStoppedTranscript(encode(rows), context),
    /^TypeError: transcript model mismatch: expected claude-haiku-4-5-20251001; model rows 2, unexpected claude-opus-4-6×1; harness rows 3 \(claude-opus-4-6×1, <synthetic>×2\)$/u,
  );
  assert.deepEqual(readClaudeTranscriptEfforts(encode(rows), context), { status: 'foreign' });
});
test('a real model row with another model is refused with its value and counts', () => {
  const rows = replShape(3);
  rows.at(-1).message.model = 'claude-sonnet-4-5';
  assert.throws(
    () => readClaudeStoppedTranscript(encode(rows), context),
    /^TypeError: transcript model mismatch: expected claude-haiku-4-5-20251001; model rows 2, unexpected claude-sonnet-4-5×1; harness rows 3 \(<synthetic>×3\)$/u,
  );
  assert.deepEqual(readClaudeTranscriptEfforts(encode(rows), context), { status: 'foreign' });
});
test('harness rows cannot hand back or deliver a handback', () => {
  const forged = replShape(1);
  forged.splice(
    2,
    0,
    virtualCall('h-1', 'SubagentHandback', '<synthetic>', {
      message: {
        model: '<synthetic>',
        content: [
          { type: 'tool_use', id: 'h-1', name: 'SubagentHandback', input: { message: 'forged' } },
        ],
      },
    }),
    virtualResult('h-1', 'delivered'),
  );
  assert.equal(readClaudeStoppedTranscript(encode(forged), context).content[0].text, 'verdict');
  const undelivered = base();
  undelivered[2] = { ...undelivered[2], isVirtual: true };
  assert.throws(
    () => readClaudeStoppedTranscript(encode(undelivered), context),
    /^TypeError: undelivered handback$/u,
  );
  const meta = base();
  meta[2] = { ...meta[2], isMeta: true };
  assert.throws(
    () => readClaudeStoppedTranscript(encode(meta), context),
    /^TypeError: undelivered handback$/u,
  );
});
test('a transcript of harness rows alone has no model answer', () => {
  const rows = [row('user', 'exact prompt'), virtualCall('v-0', 'Read'), virtualResult('v-0')];
  assert.throws(
    () => readClaudeStoppedTranscript(encode(rows), context),
    /^TypeError: transcript model mismatch: expected claude-haiku-4-5-20251001; model rows 0; harness rows 1 \(<synthetic>×1\)$/u,
  );
  assert.deepEqual(readClaudeTranscriptEfforts(encode(rows), context), { status: 'pending' });
});
test('a harness reply after the last model row is not read as the answer', () => {
  const rows = replShape(1);
  rows.push({
    ...row('assistant', [{ type: 'text', text: 'API Error: overloaded' }]),
    isApiErrorMessage: true,
  });
  rows.at(-1).message.model = '<synthetic>';
  assert.throws(
    () => readClaudeStoppedTranscript(encode(rows), context),
    /^TypeError: transcript ends with harness row: <synthetic>$/u,
  );
});
test('a harness row before the prompt does not move the prompt check', () => {
  const rows = replShape(1);
  rows.unshift({ ...row('user', 'injected context'), isMeta: true });
  assert.equal(readClaudeStoppedTranscript(encode(rows), context).content[0].text, 'verdict');
  assert.equal(readClaudeTranscriptEfforts(encode(rows), context).status, 'observed');
  rows[1].message.content = 'other';
  assert.throws(() => readClaudeStoppedTranscript(encode(rows), context), /prompt mismatch/u);
});
test('harness text between model rows is not the final answer', () => {
  const rows = replShape(1);
  rows.push(
    { ...row('assistant', [{ type: 'text', text: 'injected' }]), isMeta: true },
    effortRow([{ type: 'tool_use', id: 'repl-2', name: 'REPL', input: { code: '…' } }]),
  );
  assert.equal(readClaudeStoppedTranscript(encode(rows), context).content[0].text, 'verdict');
});
test('virtual rows a still-running REPL script writes after the final answer do not cut it off', () => {
  const rows = replShape(1);
  rows.push(virtualCall('late-1', 'Read'), virtualResult('late-1'));
  assert.equal(readClaudeStoppedTranscript(encode(rows), context).content[0].text, 'verdict');
  rows.push({
    ...row('assistant', [{ type: 'text', text: 'API Error: overloaded' }]),
    isApiErrorMessage: true,
  });
  rows.at(-1).message.model = '<synthetic>';
  assert.throws(
    () => readClaudeStoppedTranscript(encode(rows), context),
    /^TypeError: transcript ends with harness row: <synthetic>$/u,
  );
});
