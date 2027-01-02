// Rule ids of the policy documents (docs/policies/README.md `규칙 id와 인용`). The check reads the shape of a line, not
// its meaning, so it promises only this: the number of lines that do not start with an id stays what this file records
// per document, one id is not written twice in a document, and an id carries the prefix of its document. Whether a
// line without an id is a rule is for the author and the reviewer.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { policyPrefixes } from './policy-first-check.mjs';

const policyRoot = fileURLToPath(new URL('../../../docs/policies/', import.meta.url));
const read = (name) => readFileSync(resolve(policyRoot, name), 'utf8');

// Lines without an id: explanations, reasons, links, examples, follow-up lists, and the conditions under a numbered
// lead sentence. Give a new rule the next id of its document. Change a number here only for a line that is not a rule.
const UNNUMBERED_LINES = {
  'access-eligibility': 3,
  account: 0,
  authentication: 0,
  'chat-lifecycle': 10,
  'community-safety': 8,
  'data-retention': 27,
  'dependency-security': 12,
  'incident-enforcement': 24,
  'legal-basis': 12,
  'matching-algorithm': 24,
  'matching-lifecycle': 14,
  'notification-inbox': 2,
  'operational-observability': 0,
  'operator-access': 7,
  'production-runtime-safety': 7,
  'profile-model': 2,
  'roommate-searching': 4,
  'season-lifecycle': 16,
  'season-participation': 11,
  'service-boundary': 0,
  'support-communication': 21,
};

// Ids these documents wrote twice, or borrowed from another document, before this check.
const REPEATED_IDS = { 'legal-basis': ['LB-R1', 'LB-R2', 'LB-R8'] };
const BORROWED_IDS = { 'legal-basis': ['DR-R4'] };

const RULE_ID = /\*\*([A-Z]{2,3}-R\d+)\*\*/gu;
// An id cited in the middle of a line is not the id of that line. A table row may start with its row number.
const STARTS_WITH_ID = /^(?:\|\s*(?:\d+\s*\|\s*)?|[-*] |\d+\. |> )?\*\*[A-Z]{2,3}-R\d+\*\*/u;
const SKIPPED_SECTION = /변경 이력|문서 범위/u;

// Table rows, top-level list items, paragraphs and quotes outside code blocks and the skipped sections. A wrapped or
// nested line belongs to the block above it.
export function policyLines(text) {
  const blocks = [];
  let current = null;
  let skipped = false;
  let fenced = false;
  let table = false;
  const open = (line) => {
    current = { text: line };
    if (!skipped) blocks.push(current);
  };
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^\s*```/u.test(line)) {
      fenced = !fenced;
      current = null;
      continue;
    }
    if (fenced) continue;
    const heading = /^#+ (.*)$/u.exec(line);
    if (heading) {
      skipped = SKIPPED_SECTION.test(heading[1]);
      current = null;
      table = false;
    } else if (line.trim() === '') {
      if (current && !current.item) current = null;
      table = false;
    } else if (line.startsWith('|')) {
      if (table) open(line);
      else index += 1; // the header row and its separator
      table = true;
      current = null;
    } else if (/^(?:[-*]|\d+\.) /u.test(line)) {
      open(line);
      current.item = true;
    } else if (current && (!current.item || line.startsWith(' ') || lines[index - 1].trim() !== ''))
      current.text += `\n${line}`;
    else open(line);
  }
  return blocks.map((block) => block.text);
}

const idsIn = (text) => [...text.matchAll(RULE_ID)].map((match) => match[1]);
const unnumbered = (text) => policyLines(text).filter((line) => !STARTS_WITH_ID.test(line)).length;
const repeated = (text) => {
  const ids = idsIn(text);
  return [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))].sort();
};
const borrowed = (text, prefix) =>
  [...new Set(idsIn(text).filter((id) => !id.startsWith(`${prefix}-R`)))].sort();

const documents = readdirSync(policyRoot)
  .filter((name) => name.endsWith('.md') && name !== 'README.md')
  .map((name) => name.slice(0, -'.md'.length))
  .sort();

test('the number of policy lines without a rule id is the recorded one', () => {
  const actual = Object.fromEntries(
    documents.map((name) => [name, unnumbered(read(`${name}.md`))]),
  );
  assert.deepEqual(
    actual,
    UNNUMBERED_LINES,
    '정책 문서에 번호 없는 줄의 수가 달라졌습니다. 규칙이면 그 문서의 마지막 번호 다음을 붙이고, 규칙이 아니면 UNNUMBERED_LINES의 수를 고치세요.',
  );
});

test('a policy document writes each rule id once', () => {
  for (const name of documents)
    assert.deepEqual(
      repeated(read(`${name}.md`)),
      REPEATED_IDS[name] ?? [],
      `${name}.md: 겹친 번호`,
    );
});

test('a policy rule id carries the prefix of its document', () => {
  const prefixes = policyPrefixes(read('README.md'));
  for (const name of documents) {
    assert.ok(prefixes.has(name), `${name}.md: 정책 README 표에 접두어가 없음`);
    assert.deepEqual(
      borrowed(read(`${name}.md`), prefixes.get(name)),
      BORROWED_IDS[name] ?? [],
      `${name}.md: 다른 문서의 접두어`,
    );
  }
});

test('the line reader sees a rule in every shape and skips what is not a line of its own', () => {
  const sample = [
    '## 문서 범위',
    '',
    '이 문서는 견본이다.',
    '',
    '## 규칙',
    '',
    '| 항목 | 정책 |',
    '| --- | --- |',
    '| **AA-R1** 가 | 나 |',
    '| 번호 없는 행 | 나 |',
    '',
    '- **AA-R2** 항목',
    '  이어진 줄',
    '  - 딸린 항목',
    '- 번호 없는 항목',
    '',
    '**AA-R3** 문단',
    '이어진 줄',
    '',
    '다른 번호(**BB-R9**)를 인용한 번호 없는 문단',
    '',
    '번호 없는 문단',
    '',
    '> 번호 없는 인용',
    '',
    '```text',
    'code',
    '```',
    '',
    '## 변경 이력',
    '',
    '| 날짜 | 변경 |',
    '| --- | --- |',
    '| 2027-01-01 | 견본 |',
  ].join('\n');
  assert.equal(policyLines(sample).length, 8);
  assert.equal(unnumbered(sample), 5);
  assert.deepEqual(repeated(`${sample}\n**AA-R2**`), ['AA-R2']);
  assert.deepEqual(borrowed(sample, 'AA'), ['BB-R9']);
});
