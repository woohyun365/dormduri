// Reading the stream JSON transcript of one `claude -p` run (field names: Claude Code headless documentation) and the
// scans the runner makes over trial output: forbidden strings (answer leak) and the key (value, API secret key shape and
// the common encodings of the value).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { API_SECRET_KEY_PATTERN, REVIEW_RUN_COMMAND } from './constants.mjs';

export const USAGE_FIELDS = [
  'subtype',
  'is_error',
  'api_error_status',
  'duration_ms',
  'duration_api_ms',
  'num_turns',
  'total_cost_usd',
  'usage',
  'modelUsage',
  'permission_denials',
];

// entries: [{ line, receivedAt }] in arrival order.
export function readTranscript(entries) {
  let init = null;
  let result = null;
  const messages = [];
  for (const entry of entries) {
    let message;
    try {
      message = JSON.parse(entry.line);
    } catch {
      continue;
    }
    if (!message || typeof message !== 'object') continue;
    messages.push({ message, receivedAt: entry.receivedAt });
    if (message.type === 'system' && message.subtype === 'init') init = message;
    if (message.type === 'result') result = message;
  }
  return { init, result, messages };
}

// The shape in which one `claude -p` run prints its result: exactly one `type: "result"` line, which is the last line
// that parses as JSON, exactly one system init line, and the same non-empty session_id on both. A process in the
// container can print lines of its own, so a transcript out of this shape is not judged by its result line.
export function transcriptShape(entries) {
  const values = [];
  for (const entry of entries) {
    try {
      values.push(JSON.parse(entry.line));
    } catch {
      // Not a JSON line.
    }
  }
  const isObject = (value) => value !== null && typeof value === 'object';
  const results = values.filter((value) => isObject(value) && value.type === 'result');
  const inits = values.filter(
    (value) => isObject(value) && value.type === 'system' && value.subtype === 'init',
  );
  const sessionId = inits[0]?.session_id;
  return {
    resultLines: results.length,
    initLines: inits.length,
    ok:
      results.length === 1 &&
      values.at(-1) === results[0] &&
      inits.length === 1 &&
      typeof sessionId === 'string' &&
      sessionId !== '' &&
      results[0].session_id === sessionId,
  };
}

export const usageOf = (result) =>
  result
    ? Object.fromEntries(
        USAGE_FIELDS.filter((field) => Object.hasOwn(result, field)).map((field) => [
          field,
          result[field],
        ]),
      )
    : null;

const blocks = (message) =>
  Array.isArray(message.message?.content) ? message.message.content : [];

// The time from each Bash `review-run` call to its result, as the runner received the two lines.
export function reviewRunCalls(messages) {
  const started = new Map();
  for (const { message, receivedAt } of messages)
    for (const block of blocks(message))
      if (
        block.type === 'tool_use' &&
        block.name === 'Bash' &&
        REVIEW_RUN_COMMAND.test(String(block.input?.command ?? ''))
      )
        started.set(block.id, receivedAt);
  const ended = new Map();
  for (const { message, receivedAt } of messages)
    for (const block of blocks(message))
      if (block.type === 'tool_result') ended.set(block.tool_use_id, receivedAt);
  return [...started].map(([id, at]) => ({
    durationMs: ended.has(id) ? ended.get(id) - at : null,
  }));
}

export const forbiddenFound = (text, strings) => strings.filter((value) => text.includes(value));

// A shorter value has pieces short enough to turn up in ordinary text.
const ENCODED_KEY_MIN_LENGTH = 32;

// Text as its letters and digits alone, without the heads of character escapes (a backslash and n, r, t, x or u00).
// Line breaks, quotes, spaces, diff marks, percent signs, further backslashes and the - _ + / of base64 go with the
// rest, so a value split by them reads as one run.
const lettersAndDigits = (text) =>
  text.replace(/\\(?:[nrt]|x|u00)/gu, '').replace(/[^A-Za-z0-9]+/gu, '');

// What the key leaves in lettersAndDigits of a text that holds it as text, base64 or hex. In base64 a value stands in one
// of three ways, by the number of bytes before it modulo 3; the characters that mix in a neighbour's bits are left out:
// the first ones after 1 or 2 bytes, and the last group unless the key fills it.
function keyPieces(key) {
  const bytes = Buffer.from(key);
  const base64 = [0, 1, 2].map((before) => {
    const text = Buffer.concat([Buffer.alloc(before), bytes]).toString('base64');
    const start = before === 0 ? 0 : before + 1;
    return text.slice(start, Math.floor((before + bytes.length) / 3) * 4);
  });
  const hex = bytes.toString('hex');
  return [key, ...base64, hex, hex.toUpperCase()].map(lettersAndDigits).filter(Boolean);
}

function encodedKeyFound(text, key) {
  if (key.length < ENCODED_KEY_MIN_LENGTH) return false;
  const run = lettersAndDigits(text);
  return keyPieces(key).some((piece) => run.includes(piece));
}

export const keyFound = (text, key) =>
  (key !== '' && text.includes(key)) ||
  API_SECRET_KEY_PATTERN.test(text) ||
  encodedKeyFound(text, key);

// Every file under a directory, for the key scan.
export function filesUnder(directory) {
  const files = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) files.push(path);
    }
  };
  walk(directory);
  return files;
}

// A key value is ASCII, so a UTF-8 read finds it in any file, binary or not.
export const directoryHasKey = (directory, key) =>
  filesUnder(directory).some((path) => keyFound(readFileSync(path, 'utf8'), key));
