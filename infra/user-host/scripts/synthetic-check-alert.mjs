#!/usr/bin/env node
// Auth 합성 점검의 연속 실패 판정과 Slack 한 줄(auth e2e verification D-AEV4, 카탈로그 VO-14). 점검이 실패한 run의 점검 job에서만
// 돈다. 같은 workflow의 바로 앞 완료 run(main)에서 점검 job 결론을 GitHub API(`actions: read`)로 읽어 그것도 실패면 Slack에 한 줄을
// 보낸다. 앞 run의 점검 job이 건너뜀(스위치 꺼짐)·취소·성공이거나 앞 run이 없으면 연속으로 세지 않는다. 늦어지거나 빠진 run은
// 세지 않는다(완료 run만 본다). Slack 한 줄에는 실패 분류만 쓰고 run 주소·계정 값은 쓰지 않는다.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FAILURE_KINDS } from './auth-smoke.mjs';

export const WORKFLOW_FILE = 'auth-synthetic-check.yml';
export const CHECK_JOB_NAME = 'Check the synthetic login';

// 완료 run 목록(최신 먼저)에서 이번 run 바로 앞 run.
export function previousRun(runs, currentRunNumber) {
  return (
    runs
      .filter((run) => run.status === 'completed' && run.run_number < currentRunNumber)
      .sort((a, b) => b.run_number - a.run_number)[0] ?? null
  );
}

// 앞 run의 점검 job 결론. job이 없으면(gate가 막음) 'absent'.
export function checkConclusion(jobs) {
  return jobs.find((job) => job.name === CHECK_JOB_NAME)?.conclusion ?? 'absent';
}

export const isConsecutiveFailure = (conclusion) => conclusion === 'failure';

export function slackMessage(kind) {
  return `dormduri Auth 합성 점검이 2회 연속 실패했습니다(분류: ${FAILURE_KINDS[kind] ?? '알 수 없음'}). GitHub Actions의 Auth synthetic check run을 확인하세요.`;
}

async function getJson(fetch, url, token) {
  const response = await fetch(url, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`GitHub API ${response.status}`);
  return response.json();
}

export async function judgeAndAlert({ fetch = globalThis.fetch, env }) {
  const api = env.GITHUB_API_URL ?? 'https://api.github.com';
  const repository = env.GITHUB_REPOSITORY;
  const token = env.GITHUB_TOKEN;
  const runs = await getJson(
    fetch,
    `${api}/repos/${repository}/actions/workflows/${WORKFLOW_FILE}/runs?branch=main&status=completed&per_page=20`,
    token,
  );
  const previous = previousRun(runs.workflow_runs ?? [], Number(env.GITHUB_RUN_NUMBER));
  if (!previous) return { previous: 'none', alert: 'not-needed' };
  const { jobs = [] } = await getJson(
    fetch,
    `${api}/repos/${repository}/actions/runs/${previous.id}/jobs?per_page=50`,
    token,
  );
  const conclusion = checkConclusion(jobs);
  if (!isConsecutiveFailure(conclusion)) return { previous: conclusion, alert: 'not-needed' };
  if (!env.SLACK_WEBHOOK_URL) return { previous: conclusion, alert: 'no-webhook' };
  const response = await fetch(env.SLACK_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: slackMessage(env.FAILURE_KIND) }),
    signal: AbortSignal.timeout(15000),
  });
  return { previous: conclusion, alert: response.ok ? 'sent' : 'failed' };
}

const isDirectExecution = () =>
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution()) {
  const result = await judgeAndAlert({ env: process.env }).catch((error) => ({
    previous: 'unknown',
    alert: `error-${error.name}`,
  }));
  console.log(`synthetic-check-alert previous=${result.previous} alert=${result.alert}`);
  process.exitCode = ['sent', 'not-needed'].includes(result.alert) ? 0 : 1;
}
