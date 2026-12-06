import assert from 'node:assert/strict';
import test from 'node:test';

import { readTranscript, reviewRunCalls } from './transcript.mjs';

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
