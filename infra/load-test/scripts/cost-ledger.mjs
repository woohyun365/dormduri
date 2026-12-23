#!/usr/bin/env node
// 부하 시험의 비용 장부. 운영자 자리에서 돈다. 청구는 늦게 나오므로 멈출지는 켜 둔 시간과 단가로 정한다. RDS가 CPU를 계속 최대로
// 쓰는 최악 단가로 판정한다.
//   node cost-ledger.mjs <장부 JSON>      { "runs": [{ "runId", "createdAt", "deletedAt" | null }] }
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// 서울 단가(시간당 USD). 원본은 infra/load-test/README.md '비용'이다.
export const HOURLY_RATES = Object.freeze({
  'Lightsail 4 GB': 0.03225,
  'RDS db.t4g.micro': 0.025,
  'RDS gp3 20 GB': 0.0036,
  'EC2 c7g.large': 0.0816,
  'EBS gp3 30 GB': 0.0037,
  '공인 IPv4': 0.005,
  'DB secret': 0.0005,
});
// vCPU 둘이 100%면 기준 10%를 넘는 1.8 vCPU에 credit 초과 요금 $0.075가 붙는다.
const SURPLUS_CREDIT_RATE = 1.8 * 0.075;
export const LIMITS = Object.freeze({
  askUsd: 8,
  stopUsd: 10,
  runHours: 12,
  runWarnHours: 11,
  totalHours: 33,
});

const sum = (values) => values.reduce((total, value) => total + value, 0);
export const baseRate = sum(Object.values(HOURLY_RATES));
export const worstRate = baseRate + SURPLUS_CREDIT_RATE;

/** 금액만으로 본 판정. 상한과 같으면 넘은 것으로 본다. */
export const costStep = (usd) =>
  usd >= LIMITS.stopUsd ? 'stop' : usd >= LIMITS.askUsd ? 'ask' : 'ok';

/** 회차마다 켜 둔 시간과 금액, 그리고 지금 해야 할 일. 지운 시각이 없으면 지금까지로 센다. */
export function costLedger({ runs }, now = new Date()) {
  const rows = runs.map(({ runId, createdAt, deletedAt }) => {
    const hours = (Date.parse(deletedAt ?? now.toISOString()) - Date.parse(createdAt)) / 3_600_000;
    if (!(hours >= 0)) throw new Error(`run ${runId}: the times are missing or reversed`);
    return {
      runId,
      createdAt,
      deletedAt: deletedAt ?? null,
      hours,
      base: hours * baseRate,
      worst: hours * worstRate,
    };
  });
  const hours = sum(rows.map((row) => row.hours));
  const worst = sum(rows.map((row) => row.worst));
  const reasons = [];
  if (costStep(worst) === 'stop') reasons.push(`cost reached $${LIMITS.stopUsd}`);
  if (hours >= LIMITS.totalHours) reasons.push(`total time reached ${LIMITS.totalHours} hours`);
  for (const row of rows) {
    if (row.deletedAt === null && row.hours >= LIMITS.runWarnHours)
      reasons.push(`run ${row.runId} is on for ${LIMITS.runWarnHours} hours`);
  }
  const verdict = reasons.length ? 'stop' : costStep(worst);
  if (verdict === 'ask') reasons.push(`cost reached $${LIMITS.askUsd}; ask before a new run`);
  return { rows, hours, base: sum(rows.map((row) => row.base)), worst, verdict, reasons };
}

export function renderLedger({ rows, hours, base, worst, verdict, reasons }) {
  const usd = (value) => `$${value.toFixed(2)}`;
  return [
    '| 회차 | 만든 시각(UTC) | 지운 시각(UTC) | 시간 | 기본 | 최악 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| ${row.runId} | ${row.createdAt} | ${row.deletedAt ?? '켜져 있음'} | ${row.hours.toFixed(2)} | ${usd(row.base)} | ${usd(row.worst)} |`,
    ),
    `| 합계 | | | ${hours.toFixed(2)} | ${usd(base)} | ${usd(worst)} |`,
    '',
    `판정: ${verdict}${reasons.length ? ` (${reasons.join('; ')})` : ''}`,
    '',
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ledger = costLedger(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  process.stdout.write(renderLedger(ledger));
  process.exitCode = { ok: 0, ask: 3, stop: 4 }[ledger.verdict];
}
