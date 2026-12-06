// The executor's input channels (OSS-EVAL plan 3.1 input channel table, Owner 9): every value of the `claude -p` call
// comes from a spec field (through the verified contents of `run` check 4) or a runner-version constant. The host side
// of the answer path also lives here: it answers the questions the in-container answer server writes to the exchange
// directory from the verified Owner answer table.
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';

import {
  ANSWER_ARGS,
  CONSTANT_ENV,
  DEFAULT_ANSWER,
  KEY_VARIABLE,
  OUTPUT_FORMAT_ARGS,
} from './constants.mjs';

export function executorCall(spec, verified, key) {
  return {
    args: [
      '-p',
      ...OUTPUT_FORMAT_ARGS,
      '--model',
      spec.parent.model,
      '--effort',
      spec.parent.effort,
      '--permission-mode',
      spec.parent.permissionMode,
      '--max-budget-usd',
      String(spec.caps.costUsd),
      ...ANSWER_ARGS,
    ],
    env: { ...CONSTANT_ENV, [KEY_VARIABLE]: key },
    prompt: verified.instruction.toString('utf8'),
    inputs: verified.trialInputs.map((input) => ({
      kind: input.kind,
      target: input.target,
      contentBase64: input.content.toString('base64'),
    })),
  };
}

// The answer of the first table entry whose match strings all occur in the question (case ignored), else null.
export function tableAnswer(table, question) {
  const text = String(question).toLowerCase();
  const entry = table?.answers.find((candidate) =>
    candidate.match.every((part) => text.includes(part.toLowerCase())),
  );
  return entry ? entry.answer : null;
}

export function answerQuestions(table, questions) {
  const answers = {};
  let outOfTable = 0;
  for (const { question } of questions) {
    const answer = tableAnswer(table, question);
    if (answer === null) outOfTable += 1;
    answers[question] = answer ?? DEFAULT_ANSWER;
  }
  return { answers, outOfTable };
}

// The output mount is writable from the container, so the host never follows a name the container may have planted:
// it acts on the exchange directory only while that is a real directory (not a link), reads a question only from a
// regular file opened without following a link or waiting on a FIFO, and writes an answer only by creating a new file.
const EXCHANGE_FILE = /^[\w.-]+\.(?:question|answer|denied)\.json$/u;
const EXCHANGE_FILE_BYTES = 1024 * 1024;

const realDirectory = (directory) => {
  try {
    return lstatSync(directory).isDirectory();
  } catch {
    return false;
  }
};

const names = (directory) => {
  if (!realDirectory(directory)) return [];
  try {
    return readdirSync(directory);
  } catch {
    return [];
  }
};

// The content of a regular file of at most EXCHANGE_FILE_BYTES, else null. The open does not follow a link and does
// not wait on a FIFO.
export function readRegularFile(path) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    return stat.isFile() && stat.size <= EXCHANGE_FILE_BYTES ? readFileSync(fd) : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// Creates `path` with the text; an existing name of any kind (a file, a link, a directory) is left as it is.
function createFile(path, text) {
  let fd;
  try {
    fd = openSync(
      path,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o644,
    );
    writeSync(fd, text);
  } catch {
    // The container made that name first; its question stays unanswered.
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

const pending = (directory) => {
  const listed = names(directory);
  const answered = new Set(
    listed.filter((name) => name.endsWith('.answer.json')).map((name) => name.slice(0, -12)),
  );
  return listed
    .filter((name) => name.endsWith('.question.json'))
    .map((name) => name.slice(0, -14))
    .filter((id) => !answered.has(id))
    .sort();
};

// Answers every unanswered question file in the exchange directory; returns the counts it added.
export function answerPending(directory, table) {
  let questions = 0;
  let outOfTable = 0;
  for (const id of pending(directory)) {
    // A question file that is not a regular file holding the answer server's JSON is closed with no answer and not
    // counted.
    let request = null;
    try {
      request = JSON.parse(String(readRegularFile(join(directory, `${id}.question.json`))));
    } catch {
      request = null;
    }
    const asked = Array.isArray(request?.input?.questions)
      ? request.input.questions.filter((item) => typeof item?.question === 'string')
      : [];
    const answered = answerQuestions(table, asked);
    questions += asked.length;
    outOfTable += answered.outOfTable;
    createFile(
      join(directory, `${id}.answer.json`),
      `${JSON.stringify({ answers: answered.answers })}\n`,
    );
  }
  return { questions, outOfTable };
}

// The exchange files to export: regular question, answer and denial JSON files, read without following links.
export function exchangeFiles(directory) {
  return names(directory)
    .filter((name) => EXCHANGE_FILE.test(name))
    .sort()
    .map((name) => ({ name, content: readRegularFile(join(directory, name)) }))
    .filter(({ content }) => content !== null);
}

// Entries under the mount that are neither a regular file nor a directory (links, FIFOs, sockets, devices).
export function foreignEntries(mount) {
  let count = 0;
  const walk = (directory) => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) walk(join(directory, entry.name));
      else if (!entry.isFile()) count += 1;
    }
  };
  walk(mount);
  return count;
}

export function countDenials(directory) {
  return names(directory).filter((name) => name.endsWith('.denied.json')).length;
}
