#!/usr/bin/env node
// The question answer path of an eval trial (Owner 2026-12-06 answer 2): a stdio MCP server whose one tool is the
// `claude -p --permission-prompt-tool`. Claude Code offers AskUserQuestion in print mode only with such a permission
// host. A question goes to the host runner through the exchange directory of the output mount and the host's answer
// (from the verified Owner answer table) comes back as `{"behavior":"allow","updatedInput":{questions, answers}}`.
// Every other permission request is denied, as `--permission-prompts none` would. Node built-in modules only.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import {
  ANSWER_SERVER,
  ANSWER_TOOL,
  CONTAINER,
  DENY_MESSAGE,
  EXCHANGE_DIRECTORY,
  QUESTION_TOOL,
} from '../constants.mjs';

const POLL_MS = 100;
let sequence = 0;

const writeAtomic = (path, value) => {
  writeFileSync(`${path}.tmp`, `${JSON.stringify(value)}\n`);
  renameSync(`${path}.tmp`, path);
};

// Writes `<n>.question.json` and waits for the host's `<n>.answer.json` ({ answers }). The host creates the answer file
// and then writes it, so a read that finds it empty or partly written waits for the next poll.
export async function askThroughExchange(directory, request) {
  mkdirSync(directory, { recursive: true });
  sequence += 1;
  const id = `${process.pid}-${String(sequence).padStart(4, '0')}`;
  writeAtomic(join(directory, `${id}.question.json`), request);
  const answerPath = join(directory, `${id}.answer.json`);
  for (;;) {
    try {
      return JSON.parse(readFileSync(answerPath, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
    await delay(POLL_MS);
  }
}

export function recordDenial(directory, toolName) {
  mkdirSync(directory, { recursive: true });
  sequence += 1;
  const id = `${process.pid}-${String(sequence).padStart(4, '0')}`;
  writeAtomic(join(directory, `${id}.denied.json`), { tool_name: toolName });
}

const TOOL = {
  name: ANSWER_TOOL,
  description: 'Permission prompt tool of the eval runner.',
  inputSchema: {
    type: 'object',
    properties: {
      tool_name: { type: 'string' },
      input: { type: 'object' },
      tool_use_id: { type: 'string' },
    },
    required: ['tool_name', 'input'],
  },
};

const text = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });

// One JSON-RPC message in, its response out (null for a notification). `host.ask(input)` returns { answers } for a
// question; `host.deny(toolName)` records a denied request.
export async function handleMessage(message, host) {
  const { id, method, params } = message;
  if (id === undefined || id === null) return null;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: ANSWER_SERVER, version: '1' },
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: [TOOL] });
    case 'tools/call': {
      const request = params?.arguments ?? {};
      if (params?.name !== ANSWER_TOOL || typeof request.tool_name !== 'string')
        return reply({ ...text({ behavior: 'deny', message: DENY_MESSAGE }), isError: true });
      if (request.tool_name === QUESTION_TOOL && Array.isArray(request.input?.questions)) {
        const { answers } = await host.ask(request.input);
        return reply(text({ behavior: 'allow', updatedInput: { ...request.input, answers } }));
      }
      host.deny(request.tool_name);
      return reply(text({ behavior: 'deny', message: DENY_MESSAGE }));
    }
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `unknown method ${method}` } };
  }
}

function main() {
  const directory = join(CONTAINER.out, EXCHANGE_DIRECTORY);
  const host = {
    ask: (input) => askThroughExchange(directory, { tool_name: QUESTION_TOOL, input }),
    deny: (toolName) => recordDenial(directory, toolName),
  };
  const lines = createInterface({ input: process.stdin });
  lines.on('line', async (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const response = await handleMessage(message, host);
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
