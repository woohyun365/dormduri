import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  entryChannelSchema,
  entryPageSchema,
  entrySignalActionSchema,
  PRODUCT_METRICS_POLICY_ROWS,
  PRODUCT_METRICS_POLICY_TABLE,
} from '@repo/product-metrics-contract';
import { describe, expect, it } from 'vitest';

import { policyRowsSince } from '#compliance/legal/domain/policy-table-rows.policy.js';
import { PRODUCT_METRICS_METRIC_DEFINITIONS } from '#engagement/product-metrics/observability/product-metrics-metric.definitions.js';
import { EntrySignalController } from '#engagement/product-metrics/signals/entry-signal.controller.js';
import { measureStage } from './measure.mjs';
import { JOURNEY_SIGNALS, LOAD_ADDRESS_COUNT, STAGES, worstEntrySignals } from './stages.js';

const api = process.cwd();
const readInfra = (path: string) => readFileSync(join(api, '../..', path), 'utf8');
const read = (path: string) => readFileSync(join(api, 'test/stress/reference', path), 'utf8');

describe('방문 신호', () => {
  it('가입하는 사람이 제품의 신호를 모두 그 차례로 보낸다', () => {
    expect(JOURNEY_SIGNALS).toEqual(entrySignalActionSchema.options);
    const walk = /function walk\([\s\S]*?\n\}/u.exec(read('k6/journey.js'))?.[0] ?? '';
    const steps = [...walk.matchAll(/(sendEntrySignal\(\w+\)|requestCode|checkCode|signUp)/gu)];
    expect(steps.map(([step]) => step)).toEqual([
      ...['sendEntrySignal(visited)', 'sendEntrySignal(signupOpened)', 'requestCode'],
      ...['checkCode', 'sendEntrySignal(emailVerified)', 'signUp'],
    ]);
  });

  it('열리지 않은 화면은 신호를 보내지 않고, 신호의 답은 로그인까지 기다린 시간에 넣지 않는다', () => {
    expect(read('k6/journey.js')).toMatch(
      /if \(get\('\/login', 'login-page'\)\.outcome === 'ok'\) \{\s+sendEntrySignal\(visited\);\s+sendEntrySignal\(signupOpened\);\s+\}/u,
    );
    expect(read('k6/public-read.k6.js')).toMatch(
      /if \(get\(page, 'public-page'\)\.outcome === 'ok'\)\s+sendEntrySignal\(/u,
    );
    const shared = /function shared\([\s\S]*?\n\}/u.exec(read('k6/addresses.k6.js'))?.[0] ?? '';
    expect(shared).toMatch(
      /if \(result\.outcome === 'ok'\) \{\s+opened = true;[^}]*sendEntrySignal\('visited'\);\s+signalMs = Date\.now\(\) - sentAt;/u,
    );
    expect(shared).toContain('recordLoginWait(Date.now() - startedAt - signalMs)');
  });

  it('세지 못했다는 답은 실패로 적고, 화면 이름은 제품의 목록에 있다', () => {
    expect(read('k6/client.js')).toMatch(/if \(body\?\.settled === false\) return 'error';/u);
    const pages = ['client.js', 'public-read.k6.js'].flatMap((file) =>
      [...read(`k6/${file}`).matchAll(/(?:entryPage = |\? | : )'([A-Z]+)'/gu)].map(
        ([, name]) => name,
      ),
    );
    expect(pages.toSorted()).toEqual(['LANDING', 'LEGAL', 'LOGIN']);
    for (const page of pages) expect(entryPageSchema.options).toContain(page);
    expect(entryChannelSchema.options).toContain('UNKNOWN');
  });

  it('모든 단계에서 주소 하나의 신호가 제품의 한도 안이고, 넘으면 계산이 잡아낸다', () => {
    const route = Object.getOwnPropertyDescriptor(EntrySignalController.prototype, 'signal')
      ?.value as object;
    const limit = Number(Reflect.getMetadata('THROTTLER:LIMITdefault', route));
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', route)).toBe(60_000);
    for (const stage of Object.values(STAGES))
      expect(worstEntrySignals(stage)).toBeLessThanOrEqual(limit);
    expect(worstEntrySignals(STAGES['journey-237']!)).toBe(2 * 2 * JOURNEY_SIGNALS.length);
    expect(worstEntrySignals(STAGES['public-read']!)).toBe(2 * JOURNEY_SIGNALS.length + 24);
    expect(worstEntrySignals(STAGES['shared-address-40']!)).toBe(40);
    expect(
      worstEntrySignals({ script: 'journey', users: LOAD_ADDRESS_COUNT * limit }),
    ).toBeGreaterThan(limit);
  });

  it('참조 환경에 더하는 처리방침은 API가 방문을 세게 하는 판이다', () => {
    const file = /COUNTING_POLICY = '([^']+)'/u.exec(
      readInfra('infra/load-test/scripts/seed-legal.mjs'),
    )?.[1];
    const draft = JSON.parse(
      readFileSync(join(api, `prisma/seed-data/reference/legal/${file}`), 'utf8'),
    ) as { sections: never; proposedEffectiveDate: string };
    const since = policyRowsSince(
      [
        {
          status: 'current',
          sections: draft.sections,
          effectiveDate: draft.proposedEffectiveDate,
        },
      ],
      { caption: PRODUCT_METRICS_POLICY_TABLE, rows: Object.values(PRODUCT_METRICS_POLICY_ROWS) },
    );
    expect(since).toBe(draft.proposedEffectiveDate);
  });

  it('API가 센 신호의 수를 표본에 담는다', () => {
    const sampler = readInfra('infra/load-test/scripts/reference-sample.sh');
    const kept = new RegExp(/grep -E '(\^\(# TYPE[^']+)'/u.exec(sampler)?.[1] ?? '(?!)', 'u');
    const [{ name }] = PRODUCT_METRICS_METRIC_DEFINITIONS;
    expect(`${name}{outcome="counted"} 1`).toMatch(kept);
    expect(`# TYPE ${name} counter`).toMatch(kept);
    expect('api_signup_source_total{outcome="counted"} 1').not.toMatch(kept);
  });
});

describe('세지 않은 방문 신호', () => {
  const START = Date.parse('2027-01-05T03:00:00Z');
  const sample = (seconds: number, counts?: Record<string, number>) => ({
    source: 'reference',
    at: new Date(START + seconds * 1_000).toISOString(),
    cpu: { total: 1_000 + seconds * 200, idle: 1_000 + seconds * 100, steal: 0 },
    memoryKiB: { total: 1, available: 1, swapFree: 0 },
    containers: {},
    api: {
      process_cpu_seconds_total: 10 + seconds,
      ...(counts && { '# TYPE api_entry_signal_total': null }),
      ...Object.fromEntries(
        Object.entries(counts ?? {}).map(([outcome, count]) => [
          `api_entry_signal_total{outcome="${outcome}"}`,
          count,
        ]),
      ),
    },
  });
  const leftOut = (samples: ReturnType<typeof sample>[], operation = 'entry-signal') =>
    measureStage({
      window: { from: START, to: START + 60_000 },
      k6: {
        requests: [{ at: START + 1_000, operation, ms: 10, outcome: 'ok' }],
        ...{ events: [], codeWaits: [], loginWaits: [], dropped: 0 },
      },
      samples,
      statements: { before: [], after: [] },
      idleBusyAverage: 0,
    }).validity.entrySignalsLeftOut;

  it('API가 세지 않는 판이거나 한도에 걸린 수만 세고, 세다가 실패한 수는 넣지 않는다', () => {
    const before = { counted: 5, failed: 1, limited: 2 };
    expect(leftOut([sample(0, before), sample(60, { ...before, counted: 90, failed: 4 })])).toBe(0);
    expect(leftOut([sample(0, before), sample(60, { ...before, limited: 5 })])).toBe(3);
    expect(leftOut([sample(0), sample(60, { not_counting: 7 })])).toBe(7);
  });

  it('구간 안에 표본이 하나뿐인 짧은 단계도 앞뒤의 표본으로 센다', () => {
    const counts = { counted: 48 };
    const around = [sample(-5, counts), sample(2, counts), sample(65, { counted: 53 })];
    expect(leftOut(around)).toBe(0);
    expect(leftOut([...around.slice(0, 2), sample(65, { ...counts, limited: 4 })])).toBe(4);
  });

  it('신호를 보냈는데 API의 수를 읽지 못하면 null이고, 보내지 않은 단계는 0이다', () => {
    expect(leftOut([sample(0), sample(60)])).toBeNull();
    expect(leftOut([sample(0), sample(60)], 'login')).toBe(0);
  });
});
