// Reading the stream JSON transcript of one `claude -p` run (field names: Claude Code headless documentation) and the
// scans the runner makes over trial output: forbidden strings (answer leak) and the key (value and API secret key
// shape).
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
      if (block.type === 'tool_result' && started.has(block.tool_use_id))
        ended.set(block.tool_use_id, receivedAt);
  return [...started].map(([id, at]) => ({
    durationMs: ended.has(id) ? ended.get(id) - at : null,
  }));
}

export const forbiddenFound = (text, strings) => strings.filter((value) => text.includes(value));

export const keyFound = (text, key) =>
  (key !== '' && text.includes(key)) || API_SECRET_KEY_PATTERN.test(text);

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
