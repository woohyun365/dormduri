// The executor's input channels (OSS-EVAL plan 3.1 input channel table, Owner 9): every value of the `claude -p` call
// comes from a spec field (through the verified contents of `run` check 4) or a runner-version constant. The host side
// of the answer path also lives here: it answers the questions the in-container answer server writes to the exchange
// directory from the verified Owner answer table.
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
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

const pending = (directory) => {
  let names;
  try {
    names = readdirSync(directory);
  } catch {
    return [];
  }
  const answered = new Set(
    names.filter((name) => name.endsWith('.answer.json')).map((name) => name.slice(0, -12)),
  );
  return names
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
    // The output mount is writable from the container, so a question file that is not the answer server's JSON is
    // closed with no answer and not counted.
    let request = null;
    try {
      request = JSON.parse(readFileSync(join(directory, `${id}.question.json`), 'utf8'));
    } catch {
      request = null;
    }
    const asked = Array.isArray(request?.input?.questions)
      ? request.input.questions.filter((item) => typeof item?.question === 'string')
      : [];
    const answered = answerQuestions(table, asked);
    questions += asked.length;
    outOfTable += answered.outOfTable;
    const path = join(directory, `${id}.answer.json`);
    writeFileSync(`${path}.tmp`, `${JSON.stringify({ answers: answered.answers })}\n`);
    renameSync(`${path}.tmp`, path);
  }
  return { questions, outOfTable };
}

export function countDenials(directory) {
  try {
    return readdirSync(directory).filter((name) => name.endsWith('.denied.json')).length;
  } catch {
    return 0;
  }
}
