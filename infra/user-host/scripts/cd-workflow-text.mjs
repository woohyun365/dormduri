// CD workflow 글을 job·step·경로 filter 단위로 읽는 test helper(CD 계약 test 셋 공용).
// YAML parser를 쓰지 않고 이 저장소 workflow의 들여쓰기 규칙(job 2칸, job 속성 4칸, step 6칸, step 속성 8칸)과 composite
// action 규칙(`runs.steps` step 4칸, 속성 6칸)에 기댄다.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const LOCAL_ACTION = /^ {8}uses: \.\/(\.github\/actions\/[a-z0-9-]+)$/u;

// composite action.yml → { inputs: {이름: default|undefined}, required: Set, outputs: Set, steps: 줄 목록 }.
export function readAction(repoRoot, directory) {
  const text = readFileSync(resolve(repoRoot, directory, 'action.yml'), 'utf8');
  const block = (name) => {
    const match = new RegExp(`^${name}:\\n((?: {2}.*\\n|\\n)*)`, 'mu').exec(text);
    return match?.[1] ?? '';
  };
  const inputs = {};
  const required = new Set();
  for (const part of block('inputs').split(/^(?= {2}[a-z0-9-]+:$)/mu)) {
    const name = /^ {2}([a-z0-9-]+):$/mu.exec(part)?.[1];
    if (!name) continue;
    const value = /^ {4}default: (.*)$/mu.exec(part)?.[1];
    inputs[name] = value === undefined ? undefined : value.replace(/^'(.*)'$/u, '$1');
    if (/^ {4}required: true$/mu.test(part)) required.add(name);
  }
  const outputs = new Set(
    [...block('outputs').matchAll(/^ {2}([a-z0-9_-]+):$/gmu)].map((match) => match[1]),
  );
  if (!/^runs:\n {2}using: composite\n {2}steps:\n/mu.test(text))
    throw new Error(`${directory}: not a composite action`);
  const steps = text
    .slice(text.indexOf('\n  steps:\n') + '\n  steps:\n'.length)
    .replace(/\n+$/u, '')
    .split('\n');
  return { inputs, required, outputs, steps };
}

// caller step 줄 → { name, id, if, continueOnError, env: 줄 목록, with: {이름: 값}, uses }.
function readCaller(lines) {
  const caller = { env: [], with: {} };
  let block;
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index];
    const property = /^ {8}([a-z-]+):(?: (.*))?$/u.exec(line);
    if (property) {
      block = property[1];
      if (block === 'id') caller.id = property[2];
      else if (block === 'if') caller.if = property[2];
      else if (block === 'continue-on-error') caller.continueOnError = property[2];
      else if (block === 'uses') caller.uses = property[2];
      else if (!['env', 'with'].includes(block))
        throw new Error(`${lines[0].trim()}: caller property ${block} is not expanded`);
      continue;
    }
    if (block === 'env') {
      if (!/^ {10}#/u.test(line)) caller.env.push(line);
      continue;
    }
    if (block !== 'with') throw new Error(`${lines[0].trim()}: unexpected line ${line}`);
    const input = /^ {10}([a-z0-9-]+): (.*)$/u.exec(line);
    if (!input) throw new Error(`${lines[0].trim()}: unexpected with line ${line}`);
    const [, name, value] = input;
    if (value === '|' || value === '>-') {
      const body = [];
      while (lines[index + 1]?.startsWith(' '.repeat(12))) body.push(lines[(index += 1)].slice(12));
      caller.with[name] = value === '|' ? body.join('\n') : body.join(' ');
    } else caller.with[name] = value;
  }
  caller.name = lines[0].slice('      - name: '.length);
  return caller;
}

// composite step 줄(4칸 들여쓰기)을 workflow step 줄(6칸)로 옮기고 caller 값을 넣는다.
function expandStep(caller, action, directory) {
  for (const name of Object.keys(caller.with))
    if (!Object.hasOwn(action.inputs, name))
      throw new Error(`${caller.name}: ${directory} has no input ${name}`);
  const values = { ...action.inputs, ...caller.with };
  for (const name of action.required)
    if (values[name] === undefined) throw new Error(`${caller.name}: ${directory} needs ${name}`);
  const out = [];
  for (const raw of action.steps) {
    const line = raw === '' ? '' : `  ${raw}`;
    const whole = /^( *)([A-Za-z_][A-Za-z0-9_-]*): \$\{\{ inputs\.([a-z0-9-]+) \}\}$/u.exec(line);
    if (whole && values[whole[3]]?.includes('\n')) {
      out.push(`${whole[1]}${whole[2]}: |`);
      for (const valueLine of values[whole[3]].split('\n')) out.push(`${whole[1]}  ${valueLine}`);
      continue;
    }
    out.push(
      line.replace(/\$\{\{ inputs\.([a-z0-9-]+) \}\}/gu, (_, name) => {
        if (values[name] === undefined)
          throw new Error(`${caller.name}: input ${name} has no value`);
        if (values[name].includes('\n'))
          throw new Error(`${caller.name}: ${name} is multi-line inline`);
        return values[name];
      }),
    );
  }
  // step마다 caller의 if·continue-on-error를 이름 다음에, caller env를 그 step env 머리(없으면 새 env)에 둔다.
  const starts = out.flatMap((line, position) => (/^ {6}- name: /u.test(line) ? [position] : []));
  for (const start of starts.reverse()) {
    let end = start + 1;
    while (end < out.length && !/^ {6}(?:- name: |#)/u.test(out[end])) end += 1;
    const step = out.slice(start, end);
    if (caller.if !== undefined && step.some((line) => /^ {8}if: /u.test(line)))
      throw new Error(`${caller.name}: an action step has its own if`);
    if (caller.env.length) {
      const env = step.findIndex((line) => line === '        env:');
      if (env >= 0) step.splice(env + 1, 0, ...caller.env);
      else step.splice(1, 0, '        env:', ...caller.env);
    }
    const head = [];
    if (caller.if !== undefined) head.push(`        if: ${caller.if}`);
    if (caller.continueOnError !== undefined)
      head.push(`        continue-on-error: ${caller.continueOnError}`);
    step.splice(1, 0, ...head);
    out.splice(start, end - start, ...step);
  }
  if (caller.id !== undefined && !out.includes(`        id: ${caller.id}`))
    throw new Error(`${caller.name}: ${directory} has no step with the caller id ${caller.id}`);
  return { lines: out, outputs: action.outputs };
}

// 같은 저장소 composite action(`uses: ./.github/actions/<이름>`)을 부르는 step을 그 action의 step으로 펼친 workflow 글.
// composite step은 caller job 안에서 돈다("Composite actions contain a series of steps that are run as a single step within the
// caller workflow"). 펼친 글에서 action step은 workflow step 들여쓰기로 오고 `${{ inputs.<이름> }}`은 caller `with` 값(없으면
// action default)이다. caller의 `if`·`continue-on-error`·`env`는 action step마다 붙는다(caller step이 건너뛰면 모두 건너뛴다).
// caller step 이름은 빠지고 caller `id`는 action 안 같은 id의 step이 갖는다. job이 caller id로 읽는 출력은 action이 선언해야 한다.
export function expandActions(source, repoRoot) {
  const lines = source.split('\n');
  const out = [];
  const callers = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^ {6}- name: /u.test(lines[index])) {
      out.push(lines[index]);
      continue;
    }
    let end = index + 1;
    while (end < lines.length && lines[end].startsWith(' '.repeat(8))) end += 1;
    const block = lines.slice(index, end);
    const uses = block.map((line) => LOCAL_ACTION.exec(line)?.[1]).find(Boolean);
    if (!uses) {
      out.push(lines[index]);
      continue;
    }
    const caller = readCaller(block);
    const expanded = expandStep(caller, readAction(repoRoot, uses), uses);
    callers.push({
      job: out.filter((line) => /^ {2}[a-z][a-z0-9_-]*:$/u.test(line)).at(-1),
      caller,
      expanded,
    });
    out.push(...expanded.lines);
    index = end - 1;
  }
  const text = out.join('\n');
  for (const [job, body] of Object.entries(jobs(text)))
    for (const { caller, expanded } of callers.filter((entry) => entry.job === `  ${job}:`))
      for (const [, name] of body.matchAll(
        new RegExp(`steps\\.${caller.id}\\.outputs\\.([a-z0-9_-]+)`, 'gu'),
      ))
        if (caller.id && !expanded.outputs.has(name))
          throw new Error(
            `${job}: ${caller.name} reads output ${name} the action does not declare`,
          );
  return text;
}

// 저장소의 workflow 파일을 composite action까지 펼쳐 읽는다.
export const readWorkflow = (repoRoot, path) =>
  expandActions(readFileSync(resolve(repoRoot, path), 'utf8'), repoRoot);

// `jobs:` 아래 두 칸 들여쓴 이름마다 그 job의 글.
export function jobs(source) {
  const body = source.slice(source.indexOf('\njobs:\n') + 7);
  const parts = body.split(/^ {2}(?=[a-z][a-z0-9_-]*:$)/mu).filter(Boolean);
  return Object.fromEntries(parts.map((part) => [part.slice(0, part.indexOf(':')), part]));
}

// job 글 → 이름 있는 step 목록(순서 유지).
export function steps(job) {
  return job
    .split(/^ {6}- name: /mu)
    .slice(1)
    .map((part) => ({ name: part.slice(0, part.indexOf('\n')), body: part }));
}

// job의 permissions block → { scope: 값 }. 값의 따옴표와 줄 끝 주석은 YAML에서 같은 값이라 떼고 읽는다.
export function permissions(job) {
  const block = /^ {4}permissions:\n((?: {6}[a-z-]+: .+\n)+)/mu.exec(job)?.[1] ?? '';
  return Object.fromEntries(
    [...block.matchAll(/^ {6}([a-z-]+): (['"]?)([a-z-]+)\2\s*(?:#.*)?$/gmu)].map((m) => [
      m[1],
      m[3],
    ]),
  );
}

export const stepIndex = (list, pattern) => list.findIndex((step) => pattern.test(step.body));

// step 글의 `run: |` block을 들여쓰기 없이 꺼낸다.
export function runScript(body) {
  const lines = body.slice(body.indexOf('run: |\n') + 'run: |\n'.length).split('\n');
  const indent = /^ */u.exec(lines[0])[0].length;
  return lines
    .filter((line) => line.trim() === '' || line.length - line.trimStart().length >= indent)
    .map((line) => line.slice(indent))
    .join('\n');
}

// push trigger의 `paths` 목록(따옴표를 뗀 값, 상위 배포 workflow). 목록 안에 주석 줄을 두지 않는다.
export function pushPaths(source) {
  const block = /^ {4}paths:\n((?: {6}- .+\n)+)/mu.exec(source)[1];
  return [...block.matchAll(/^ {6}- (\S+)$/gmu)].map((match) =>
    match[1].replace(/^'(.*)'$/u, '$1'),
  );
}

// GitHub `paths` 한 pattern: 끝의 `/**`는 그 디렉터리 아래 전부, `*`는 `/`를 넘지 않는 글자(`infra/database/*.sh`), 나머지는
// 경로 그대로. Dockerfile COPY 원본의 같은 모양 glob도 이것으로 저장소 경로에 맞춘다.
export const pathMatches = (path, filter) => {
  if (filter.endsWith('/**')) return `${path}/`.startsWith(filter.slice(0, -2));
  if (!filter.includes('*')) return filter === path;
  const pattern = filter
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, '\\$&'))
    .join('[^/]*');
  return new RegExp(`^${pattern}$`, 'u').test(path);
};

// GitHub `paths`: 마지막으로 맞은 pattern이 정한다(`!`는 제외).
export const triggers = (path, filters) =>
  filters.reduce((result, filter) => {
    if (filter.startsWith('!')) return pathMatches(path, filter.slice(1)) ? false : result;
    return pathMatches(path, filter) ? true : result;
  }, false);

// Dockerfile의 COPY 원본 → 저장소 경로(build context 기준). 다른 stage에서 복사(`--from`)는 뺀다.
export function copySources(repoRoot, dockerfile, context) {
  const text = readFileSync(resolve(repoRoot, dockerfile), 'utf8');
  return [...text.matchAll(/^COPY (?!--from)(.+)$/gmu)].flatMap((match) => {
    const parts = match[1].split(/\s+/u).filter((part) => !part.startsWith('--'));
    return parts.slice(0, -1).map((source) => (context ? `${context}/${source}` : source));
  });
}

// step 글의 env → { 이름: 값 }. `|` block 값은 줄바꿈으로 잇는다.
export function stepEnv(body) {
  const block = /^ {8}env:\n((?: {10}.*\n?)*)/mu.exec(body)?.[1] ?? '';
  const env = {};
  let name;
  for (const line of block.split('\n')) {
    const entry = /^ {10}([A-Za-z_][A-Za-z0-9_]*):(?: (.*))?$/u.exec(line);
    if (entry) {
      name = entry[1];
      env[name] = entry[2] === '|' ? '' : (entry[2] ?? '');
    } else if (name && line.startsWith(' '.repeat(12)))
      env[name] += `${env[name] ? '\n' : ''}${line.slice(12)}`;
  }
  return env;
}

// `<이름>=<값>` 쌍을 공백으로 이은 값(composite action `digests` 등) → [[이름, 값], ...]. 값은 workflow 글에서 `${{ … }}`
// 식일 수 있다(실행 때는 공백 없는 digest).
export const pairs = (value) =>
  [...value.matchAll(/(?:^|\s)([a-z0-9-]+)=(\$\{\{[^}]*\}\}|[^\s]*)/gu)].map((match) => [
    match[1],
    match[2],
  ]);

// cd-oci-build `images` 값 → [{ name, context, file, target, buildArgs }].
export const buildImages = (value) =>
  value
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      const [name, context, ...flags] = line.trim().split(/\s+/u);
      const option = (flag) => flags[flags.indexOf(flag) + 1];
      return {
        name,
        context,
        file: flags.includes('--file') ? option('--file') : undefined,
        target: flags.includes('--target') ? option('--target') : undefined,
        buildArgs: flags.flatMap((flag, index) =>
          flag === '--build-arg' ? [flags[index + 1]] : [],
        ),
      };
    });

// workflow 원문이 부르는 같은 저장소 composite action 디렉터리(`.github/actions/<이름>`).
export const localActions = (source) => [
  ...new Set([...source.matchAll(new RegExp(LOCAL_ACTION.source, 'gmu'))].map((match) => match[1])),
];

// GitHub Actions 식(`${{ … }}` 안)을 fixture context로 평가한다(CD·상위 배포 workflow의 job `if`·concurrency group 계약 test용).
// 지원: 문자열·숫자·true·false·null, 점 속성 접근, `!`, `==`·`!=`(문자열은 대소문자 무시), `&&`·`||`(GitHub처럼 피연산자 값을
// 돌려줌), 괄호, 상태 함수(`success()`·`failure()`·`cancelled()`·`always()`, context `status`로 정함), `format()`.
export function evaluate(expression, context) {
  const source = expression.replace(/^\$\{\{\s*|\s*\}\}$/gu, '');
  const tokens = [
    ...source.matchAll(
      /\s*('(?:[^']|'')*'|[0-9]+(?:\.[0-9]+)?|&&|\|\||==|!=|[!().,]|[A-Za-z_][A-Za-z0-9_-]*)/gu,
    ),
  ].map((match) => match[1]);
  if (tokens.join('').replace(/\s/gu, '') !== source.replace(/\s/gu, ''))
    throw new Error(`unsupported expression: ${source}`);
  let position = 0;
  const peek = () => tokens[position];
  const take = (expected) => {
    const token = tokens[position];
    if (expected !== undefined && token !== expected)
      throw new Error(`expected ${expected} in ${source}`);
    position += 1;
    return token;
  };
  const truthy = (value) =>
    !(value === false || value === 0 || value === '' || value === null || value === undefined);
  const equal = (left, right) =>
    typeof left === 'string' && typeof right === 'string'
      ? left.toLowerCase() === right.toLowerCase()
      : (left ?? null) === (right ?? null);
  const status = context.status ?? 'success';
  const functions = {
    success: () => status === 'success',
    failure: () => status === 'failure',
    cancelled: () => status === 'cancelled',
    always: () => true,
    format: (template, ...values) =>
      String(template).replace(/\{([0-9]+)\}/gu, (_, index) => String(values[Number(index)] ?? '')),
  };
  function primary() {
    const token = take();
    if (token === '(') {
      const value = or();
      take(')');
      return value;
    }
    if (token === '!') return !truthy(primary());
    if (token.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
    if (/^[0-9]/u.test(token)) return Number(token);
    if (token === 'true' || token === 'false') return token === 'true';
    if (token === 'null') return null;
    if (peek() === '(') {
      take('(');
      const args = [];
      while (peek() !== ')') {
        args.push(or());
        if (peek() === ',') take(',');
      }
      take(')');
      if (!functions[token]) throw new Error(`unsupported function ${token}`);
      return functions[token](...args);
    }
    let value = context[token];
    while (peek() === '.') {
      take('.');
      const key = take();
      value = value === null || value === undefined ? undefined : value[key];
    }
    return value ?? null;
  }
  function comparison() {
    let value = primary();
    while (peek() === '==' || peek() === '!=') {
      const operator = take();
      const right = primary();
      value = operator === '==' ? equal(value, right) : !equal(value, right);
    }
    return value;
  }
  function and() {
    let value = comparison();
    while (peek() === '&&') {
      take();
      const right = comparison();
      value = truthy(value) ? right : value;
    }
    return value;
  }
  function or() {
    let value = and();
    while (peek() === '||') {
      take();
      const right = and();
      value = truthy(value) ? value : right;
    }
    return value;
  }
  const value = or();
  if (position !== tokens.length) throw new Error(`unparsed tail in ${source}`);
  return value;
}
