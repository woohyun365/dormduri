import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vitest';

import * as pipeline from './alloy-pipeline.mjs';

const { FIXTURES, judgeAlloyPipeline, SENSITIVE } = pipeline;

// 실제 Alloy·Loki 실행은 infra/tooling/scripts/check/validate-runtime-configs.mjs가 한다. 여기서는 판정이 약한 결과를 거부하는지 본다.
const stored = () =>
  FIXTURES.map((fixture) => ({
    labels: {
      service: fixture.service,
      env: 'fixture',
      service_name: fixture.service,
      detected_level: 'unknown',
    },
    line: fixture.expected,
  }));

test('the expected lines pass and hold none of the sensitive input values', () => {
  assert.deepEqual(judgeAlloyPipeline(stored()), []);
  for (const value of SENSITIVE)
    assert.ok(
      FIXTURES.some((fixture) => fixture.input.includes(value)),
      `${value} is a real input value`,
    );
});

test('an unmasked line, a missing line, an extra label or a wrong service is rejected', () => {
  const cases = [
    [(entries) => (entries[1].line = FIXTURES[1].input), /Loki holds 198\.51\.100\.23/u],
    [(entries) => entries.pop(), /expected one stored line/u],
    [(entries) => (entries[0].labels.requestId = 'x'), /labels beyond the allowlist: requestId/u],
    [
      (entries) => (entries[0].labels.service_name = 'other'),
      /labels beyond the allowlist: service_name/u,
    ],
    [(entries) => (entries[7].labels.service = 'web'), /stored with service web/u],
    [
      (entries) => entries.push({ ...entries[0] }),
      new RegExp(`Loki holds ${FIXTURES.length + 1} fixture lines`, 'u'),
    ],
  ];
  for (const [change, expected] of cases) {
    const entries = stored();
    change(entries);
    assert.match(judgeAlloyPipeline(entries).join('\n'), expected, String(expected));
  }
  assert.match(
    judgeAlloyPipeline(stored(), FIXTURES, ['not-in-any-input']).join('\n'),
    /fixture input lacks the sensitive value/u,
    'a sensitive value that no input carries proves nothing',
  );
});

// ingress 렌더 경로 429 경보(infra/observability/loki/rules/ingress-alerts.yml). runAlloyPipelineCheck는 fixture를 Loki에 쓴 뒤 rule 파일의
// 식을 그대로 Loki에서 평가해, 렌더 경로 429 줄 하나만 세는지 본다. 정적 경로 429·렌더 경로 200 줄은 세지 않아야 한다.
const ruleFile = resolve(import.meta.dirname, '../../loki/rules/ingress-alerts.yml');

test('the fixture lines hold one render path 429 the rule counts and the lines it must not count', () => {
  const marked = (mark) => FIXTURES.filter((fixture) => fixture.renderLimit === mark);
  assert.equal(marked('counted').length, 1);
  assert.match(marked('counted')[0].expected, /"GET \/privacy HTTP\/1\.1" 429 /u);
  assert.deepEqual(
    marked('ignored').map((fixture) =>
      / "GET (\S+) HTTP\/1\.1" (\d{3}) /u.exec(fixture.expected)?.slice(1),
    ),
    [
      ['/_next/static/chunks/app.js', '429'],
      ['/terms', '200'],
    ],
  );
  // 앞 fixture의 번호(entries[7] 등)는 그대로다.
  assert.equal(FIXTURES[7].service, 'api');
});

// 경보 식의 경로 목록은 ingress에서 렌더 경로 한도를 include한 location과 같다. 렌더 경로를 새로 열면(ingress-config.test.mjs가
// 한도 snippet을 요구) 이 test가 경보 식에도 그 경로를 더하게 한다. 접두 location(`^~ /x/`)은 식에 `/x/.*`로 적는다. 그 밖의 꼴(정규식
// 등)에 건 한도는 식의 목록으로 나타낼 수 없어 실패한다.
test('the rule path list is the ingress locations that include the render limit', () => {
  const config = readFileSync(
    resolve(import.meta.dirname, '../../../user-host/ingress/conf.d/dormduri.conf'),
    'utf8',
  );
  const include = 'include /etc/nginx/snippets/limit-rendered.conf;';
  const limited = [...config.matchAll(/location\s+(=|\^~)\s+(\S+)\s*\{([^{}]*)\}/gu)]
    .filter(([, , , body]) => body.includes(include))
    .map(([, modifier, path]) => (modifier === '=' ? path : `${path}.*`))
    .sort();
  assert.equal(
    config.split(include).length - 1,
    limited.length,
    'every render limit include is in an exact or prefix location',
  );
  const expression = pipeline.readLokiRuleExpression(
    readFileSync(ruleFile, 'utf8'),
    'IngressRenderRateLimited',
  );
  const listed = /path=~"\^\(([^)"]*)\)\$"/u
    .exec(expression)?.[1]
    .split('|')
    .map((path) => path.replace(/\\(.)/gu, '$1'))
    .sort();
  assert.deepEqual(listed, limited);
});

test('the rule expression is read from its alert block in the rule file', () => {
  const source = [
    'groups:',
    '  - name: example',
    '    rules:',
    '      - alert: Other',
    '        expr: |',
    '          other_expression',
    '      - alert: Wanted',
    '        expr: |',
    '          sum(count_over_time({service="ingress"} [5m]))',
    '            > 0',
    '        for: 10m',
  ].join('\n');
  assert.equal(
    pipeline.readLokiRuleExpression(source, 'Wanted'),
    'sum(count_over_time({service="ingress"} [5m]))\n  > 0',
  );
  assert.throws(() => pipeline.readLokiRuleExpression(source, 'Missing'), /Missing/u);
  const expression = pipeline.readLokiRuleExpression(
    readFileSync(ruleFile, 'utf8'),
    pipeline.INGRESS_RATE_LIMIT_ALERT,
  );
  assert.match(expression, /\{service="ingress"\}/u);
});

test('the rule evaluation passes only one sample that counts one render path 429', () => {
  const vector = (...values) => ({
    status: 'success',
    data: {
      resultType: 'vector',
      result: values.map((value) => ({ metric: {}, value: [0, value] })),
    },
  });
  assert.deepEqual(pipeline.judgeRuleEvaluation(vector('1')), []);
  assert.match(pipeline.judgeRuleEvaluation(vector()).join('\n'), /counted no render path 429/u);
  assert.match(
    pipeline.judgeRuleEvaluation(vector('2')).join('\n'),
    /counted 2 render path 429 lines/u,
  );
  assert.match(pipeline.judgeRuleEvaluation(vector('1', '1')).join('\n'), /2 samples/u);
  assert.match(
    pipeline
      .judgeRuleEvaluation({
        status: 'success',
        data: { resultType: 'matrix', result: [{ metric: {}, values: [[0, '1']] }] },
      })
      .join('\n'),
    /returned a matrix result, expected a vector/u,
  );
  assert.match(
    pipeline.judgeRuleEvaluation({ status: 'error', error: 'parse error' }).join('\n'),
    /parse error/u,
  );
});
