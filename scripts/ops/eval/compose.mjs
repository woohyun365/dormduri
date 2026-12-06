// The compose project of one trial (E1 runner goal 4): its name and a reader for the runner's compose.yml. The reader
// accepts only the YAML the file uses (block maps and lists, flow lists of scalars, quoted or plain scalars,
// comments), so a static check of the file reads what Docker Compose reads.
import { COMPOSE_PROJECT, COMPOSE_TOKEN } from './constants.mjs';
import { EvalError } from './files.mjs';

export function composeProject(runId, trial) {
  if (!COMPOSE_TOKEN.test(runId) || !COMPOSE_TOKEN.test(trial))
    throw new EvalError('compose-name', 'run id and trial must be 1-24 of [a-z0-9]');
  const name = `eval-${runId}-${trial}`;
  if (!COMPOSE_PROJECT.test(name))
    throw new EvalError('compose-name', `not eval-<run>-<trial>: ${name}`);
  return name;
}

const unsupported = (line, why) => new Error(`unsupported compose YAML at line ${line}: ${why}`);

function scalar(text, line) {
  const value = text.trim();
  if (/^'(?:[^']|'')*'$/u.test(value)) return value.slice(1, -1).replaceAll("''", "'");
  if (/^"(?:[^"\\]|\\.)*"$/u.test(value)) return JSON.parse(value);
  if (/^\[.*\]$/u.test(value)) {
    const inner = value.slice(1, -1).trim();
    if (inner === '') return [];
    return inner.split(/,(?=(?:[^'"]|'[^']*'|"[^"]*")*$)/u).map((item) => {
      const parsed = scalar(item, line);
      if (typeof parsed !== 'string') throw unsupported(line, 'nested flow value');
      return parsed;
    });
  }
  if (/^[&*!|>{]/u.test(value) || value.includes(': ') || value.includes(' #'))
    throw unsupported(line, value);
  return value;
}

export function readComposeSubset(text) {
  const lines = text
    .split('\n')
    .map((raw, index) => ({ raw, number: index + 1 }))
    .filter(({ raw }) => raw.trim() !== '' && !raw.trimStart().startsWith('#'));
  for (const { raw, number } of lines)
    if (/^ *\t/u.test(raw) || raw.includes('\t')) throw unsupported(number, 'tab');
  let position = 0;
  const indentOf = (raw) => raw.length - raw.trimStart().length;

  function block(indent) {
    const first = lines[position];
    const isList = first.raw.trimStart().startsWith('- ') || first.raw.trim() === '-';
    const value = isList ? [] : {};
    while (position < lines.length) {
      const { raw, number } = lines[position];
      const current = indentOf(raw);
      if (current < indent) break;
      if (current > indent) throw unsupported(number, 'unexpected indentation');
      const body = raw.trim();
      if (isList !== body.startsWith('-')) throw unsupported(number, 'mixed list and map');
      if (isList) {
        const item = body.slice(1).trimStart();
        position += 1;
        if (/^[A-Za-z0-9_.-]+:( |$)/u.test(item)) {
          // A map item: its first key sits on the dash line, the rest are indented under it.
          const itemIndent = current + 2;
          lines.splice(position, 0, { raw: `${' '.repeat(itemIndent)}${item}`, number });
          value.push(block(itemIndent));
        } else value.push(scalar(item, number));
        continue;
      }
      const match = /^([A-Za-z0-9_.-]+):(?: (.*))?$/u.exec(body);
      if (!match) throw unsupported(number, body);
      const [, key, rest] = match;
      if (Object.hasOwn(value, key)) throw unsupported(number, `duplicate key ${key}`);
      position += 1;
      if (rest !== undefined && rest.trim() !== '') value[key] = scalar(rest, number);
      else if (position < lines.length && indentOf(lines[position].raw) > current)
        value[key] = block(indentOf(lines[position].raw));
      else value[key] = null;
    }
    return value;
  }

  if (lines.length === 0) return {};
  if (indentOf(lines[0].raw) !== 0) throw unsupported(lines[0].number, 'indented start');
  const document = block(0);
  if (position !== lines.length) throw unsupported(lines[position].number, 'trailing content');
  return document;
}
