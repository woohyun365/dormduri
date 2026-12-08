import assert from 'node:assert/strict';
import test from 'node:test';

import { readTranscript, reviewRunCalls, transcriptShape } from './transcript.mjs';

const entry = (value, receivedAt = 0) => ({
  line: typeof value === 'string' ? value : JSON.stringify(value),
  receivedAt,
});

test('the transcript reader skips lines that are not JSON objects', () => {
  const { init, result, messages } = readTranscript([
    entry('not json'),
    entry('null'),
    entry('5'),
    entry('"text"'),
    entry({ type: 'system', subtype: 'init', permissionMode: 'auto' }),
    entry({ type: 'result', subtype: 'success' }),
  ]);
  assert.equal(messages.length, 2);
  assert.equal(init.permissionMode, 'auto');
  assert.equal(result.subtype, 'success');
});

const init = (sessionId = 'session-1') => ({
  type: 'system',
  subtype: 'init',
  session_id: sessionId,
});
const result = (sessionId = 'session-1') => ({
  type: 'result',
  subtype: 'success',
  session_id: sessionId,
});

test('a transcript is in shape with one init, one last result and the same session id on both', () => {
  const shape = (lines) => transcriptShape(lines.map((line) => entry(line)));
  assert.deepEqual(shape([init(), { type: 'system', subtype: 'api_retry' }, result()]), {
    resultLines: 1,
    initLines: 1,
    ok: true,
  });
  // Lines that do not parse as JSON may follow the result; any JSON value may not.
  assert.equal(shape([init(), result(), 'not json', '']).ok, true);
  for (const value of ['null', '5', '"text"', '[]'])
    assert.equal(shape([init(), result(), value]).ok, false, value);
  for (const [name, lines] of [
    ['no init', [result()]],
    ['an init after the result', [result(), init()]],
    ['an empty session id', [init(''), result('')]],
    ['no session id', [{ type: 'system', subtype: 'init' }, { type: 'result' }]],
    ['a session id that is not a string', [init(1), result(1)]],
  ])
    assert.equal(shape(lines).ok, false, name);
  assert.deepEqual(shape([init(), init(), result(), result()]), {
    resultLines: 2,
    initLines: 2,
    ok: false,
  });
});

// Later system messages (retries, compaction) and other messages with an `init` subtype do not replace the init the
// permission-mode and tool-list checks read.
test('the init is the system init message only', () => {
  const { init } = readTranscript([
    entry({ type: 'system', subtype: 'init', permissionMode: 'auto', tools: ['Bash'] }),
    entry({ type: 'system', subtype: 'api_retry', attempt: 1 }),
    entry({ type: 'assistant', subtype: 'init', message: { content: [] } }),
  ]);
  assert.deepEqual(init, {
    type: 'system',
    subtype: 'init',
    permissionMode: 'auto',
    tools: ['Bash'],
  });
});

const toolUse = (id, name, input) => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', id, name, input }] },
});
const toolResult = (id) => ({
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
});

test('review runner calls are Bash tool calls of review-run only, timed to their result', () => {
  const { messages } = readTranscript([
    entry(toolUse('a', 'Bash', { command: 'ls' }), 100),
    entry(toolResult('a'), 150),
    entry(toolUse('b', 'Read', { file_path: 'review-run.json' }), 200),
    entry(toolResult('b'), 260),
    entry(
      toolUse('c', 'Bash', { command: 'node scripts/htyc.mjs claude:native review-run --round 1' }),
      300,
    ),
    entry(toolResult('c'), 4300),
    entry(toolUse('d', 'Bash', { command: 'pnpm -s claude:native review-run --round 2' }), 5000),
  ]);
  assert.deepEqual(reviewRunCalls(messages), [{ durationMs: 4000 }, { durationMs: null }]);
});
