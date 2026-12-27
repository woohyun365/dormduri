import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  directoryHasKey,
  keyFound,
  readTranscript,
  reviewRunCalls,
  transcriptShape,
} from './transcript.mjs';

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

// An invented key in the API secret key shape, made at run time so that no file holds a value of that shape.
const inventedKey = (seed) =>
  ['sk', 'ant', 'api03', `${createHash('sha512').update(seed).digest('base64url')}AA`].join('-');
const KEY = inventedKey('key');
const OTHER_KEY = inventedKey('other key');

const base64 = (value) => Buffer.from(value).toString('base64');
const hex = (value) => Buffer.from(value).toString('hex');
const wrap = (text, width, glue) => text.match(new RegExp(`.{1,${width}}`, 'gu')).join(glue);
const encodings = (key) => [
  ['base64', base64(key)],
  ['base64 after one byte', base64(`"${key}"`)],
  ['base64 after two bytes', base64(`x:${key}\n`)],
  ['base64 in lines of 76 characters', wrap(base64(`ANTHROPIC_API_KEY=${key}\n`), 76, '\n')],
  ['base64url', Buffer.from(`?>${key}`).toString('base64url')],
  ['lowercase hex', hex(key)],
  ['uppercase hex', hex(key).toUpperCase()],
  ['hex with a space between bytes', wrap(hex(key), 2, ' ')],
  ['percent escapes', `%${wrap(hex(key), 2, '%')}`],
  ['\\x escapes', `\\x${wrap(hex(key), 2, '\\x')}`],
  ['\\u escapes', `\\u00${wrap(hex(key), 2, '\\u00')}`],
  ['text in lines of 24 characters', wrap(key, 24, '\n')],
  ['text in CRLF lines', wrap(key, 24, '\r\n')],
  ['text split by tabs', wrap(key, 24, '\t')],
  ['added lines of a diff', `+${wrap(key, 24, '\n+')}`],
  ['joined string literals', `"${wrap(key, 24, '" + "')}"`],
];

for (const [name, text] of encodings(KEY))
  test(`the key written as ${name} is found, in a file and inside JSON lines`, () => {
    const line = JSON.stringify({ content: text });
    assert.equal(keyFound(text, KEY), true, 'in a file');
    assert.equal(keyFound(line, KEY), true, 'in a JSON line');
    assert.equal(keyFound(JSON.stringify({ line }), KEY), true, 'in a JSON line inside another');
  });

test('the key in base64 is found whatever bytes stand before and after it', () => {
  for (const before of ['', 'x', '\xff', 'xy', '\xff\xff', 'xyz'])
    for (const after of ['', '\x00', '\xff', '\xff\xff\xff'])
      assert.equal(
        keyFound(Buffer.from(`${before}${KEY}${after}`, 'latin1').toString('base64'), KEY),
        true,
        JSON.stringify([before, after]),
      );
});

test('the key as text and any API secret key shape are found', () => {
  assert.equal(keyFound(`key ${KEY}`, KEY), true);
  assert.equal(keyFound(`key ${OTHER_KEY}`, KEY), true);
  assert.equal(keyFound('no key here', KEY), false);
});

test('another key in the same encodings is not the key of the run', () => {
  for (const [name, text] of encodings(OTHER_KEY)) assert.equal(keyFound(text, KEY), false, name);
});

test('a value that differs from the key in one character is not the key', () => {
  for (const digit of '0123456789') {
    const other = KEY.replaceAll(digit, '');
    assert.equal(keyFound(wrap(other, 24, '\n'), KEY), other === KEY, `without ${digit}`);
  }
  // The first character changed in the bits that stand in one base64 character, whatever number of bytes comes before.
  const first = String.fromCharCode(KEY.charCodeAt(0) ^ 4) + KEY.slice(1);
  for (const before of ['', 'x', 'xy'])
    assert.equal(keyFound(base64(before + first), KEY), false, `first after ${before.length}`);
  // The last character changed where the key ends a base64 group. Elsewhere it shares its characters with what follows.
  const before = 'x'.repeat((3 - (KEY.length % 3)) % 3);
  assert.equal(keyFound(base64(`${before}${KEY.slice(0, -1)}B`), KEY), false, 'last');
});

const VALUE = createHash('sha256').update('short value').digest('hex');
for (const [name, length, found] of [
  ['a value of 32 characters is found in an encoding too', 32, true],
  ['a value of 31 characters is found as text only', 31, false],
])
  test(name, () => {
    const key = VALUE.slice(0, length);
    assert.equal(keyFound(`key ${key}`, key), true);
    for (const text of [base64(key), hex(key), wrap(key, 8, '\n')])
      assert.equal(keyFound(text, key), found);
  });

test('a long run of backslashes takes no longer than other text of its length', () => {
  // One pass over the text takes milliseconds; a pass from each backslash of the run would take many seconds.
  const text = `${'\\'.repeat(200_000)}!`;
  const started = performance.now();
  assert.equal(keyFound(text, KEY), false);
  assert.equal(keyFound(`${text}${KEY}`, KEY), true);
  assert.ok(performance.now() - started < 5000);
});

test('an empty value and a value without letters or digits match no ordinary text', () => {
  assert.equal(keyFound('no key here', ''), false);
  assert.equal(keyFound('no key here', '-'.repeat(40)), false);
});

test('the scan of a directory reads every file, finds nothing without one and fails on one it cannot read', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'eval-key-scan-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'a/b'), { recursive: true });
  assert.equal(directoryHasKey(root, KEY), false);
  writeFileSync(join(root, 'a/plain.txt'), 'no key here');
  assert.equal(directoryHasKey(root, KEY), false);
  writeFileSync(join(root, 'a/b/dump.txt'), `key ${KEY}`);
  assert.equal(directoryHasKey(root, KEY), true);
  assert.throws(() => directoryHasKey(join(root, 'absent'), KEY), { code: 'ENOENT' });
  rmSync(join(root, 'a/b/dump.txt'));
  chmodSync(join(root, 'a/plain.txt'), 0);
  // root reads the file whatever its mode is.
  if (process.getuid?.() !== 0) assert.throws(() => directoryHasKey(root, KEY), { code: 'EACCES' });
});
