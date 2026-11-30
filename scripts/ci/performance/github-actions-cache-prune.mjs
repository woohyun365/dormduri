#!/usr/bin/env node

import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { cacheFamily } from './github-actions-resource-inventory.mjs';

// The cache-warm workflow (.github/workflows/cache-warm.yml) saves every cache family on this ref only. After it saves,
// this script deletes the earlier dev entries of each family so the repository cache stays inside its limit by rule
// instead of by GitHub's least-recently-accessed eviction (docs/architecture/platform/monorepo-ci.md "Build와 cache 경계").
export const CACHE_WARM_REF = 'refs/heads/dev';
export const CACHE_WARM_WORKFLOW = 'cache-warm.yml';

// The cache-warm job outputs, one kept key per family.
const KEEP_ENV = {
  next: 'KEEP_NEXT_KEY',
  pnpm: 'KEEP_PNPM_STORE_KEY',
  typescript: 'KEEP_WEB_TSC_KEY',
};

// Dev runs never overlap (the workflow concurrency group) and every newer dev push or dispatch that the workflow runs for
// queues a newer run, so the newest cache-warm run on dev holds the current keys and prunes. Any other run, a re-run of an
// older run or a run with a newer one queued behind it, deletes nothing and leaves the pruning to that newer run. A dev
// push outside the workflow's path filter starts no run, so it does not keep the newest run from pruning.
export function pruneDecision({ ref, runId, latestRunId }) {
  if (ref !== CACHE_WARM_REF) return { prune: false, reason: 'not-dev-ref' };
  if (!runId || !latestRunId) return { prune: false, reason: 'run-unknown' };
  if (String(runId) !== String(latestRunId)) return { prune: false, reason: 'newer-run-exists' };
  return { prune: true, reason: 'run-is-latest' };
}

// The dev entries to delete: every entry of a kept family except the kept key. A family whose kept entry is not in the
// listing is left whole, so a failed or evicted save never empties that family.
export function staleCacheEntries({ caches, keep }) {
  const kept = Object.entries(keep).filter(([, key]) => key);
  for (const [family, key] of kept) {
    const actual = cacheFamily(key);
    if (actual !== family)
      throw new TypeError(`kept ${family} key ${key} is a ${actual} cache key`);
  }
  const devCaches = caches.filter((cache) => cache.ref === CACHE_WARM_REF);
  const remove = [];
  const skipped = [];
  for (const [family, key] of kept) {
    if (!devCaches.some((cache) => cache.key === key)) {
      skipped.push({ family, reason: 'kept-entry-missing' });
      continue;
    }
    remove.push(
      ...devCaches.filter((cache) => cacheFamily(cache.key) === family && cache.key !== key),
    );
  }
  return { remove: remove.sort((left, right) => left.id - right.id), skipped };
}

const NOT_FOUND = Symbol('not found');

function client({ env, fetchImpl }) {
  const api = (env.GITHUB_API_URL ?? 'https://api.github.com').replace(/\/$/u, '');
  const repository = env.GITHUB_REPOSITORY;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository ?? '')) {
    throw new TypeError('GITHUB_REPOSITORY must be owner/name');
  }
  if (!env.GITHUB_TOKEN) throw new TypeError('GITHUB_TOKEN is required');
  // allowNotFound: a 404 answer returns NOT_FOUND instead of throwing (an entry that expired after the listing).
  return async (method, path, { allowNotFound = false } = {}) => {
    const response = await fetchImpl(`${api}/repos/${repository}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      method,
    });
    if (allowNotFound && response.status === 404) return NOT_FOUND;
    if (!response.ok) throw new Error(`${method} ${path} failed with ${response.status}`);
    return response.status === 204 ? null : response.json();
  };
}

async function listDevCaches(request, pageSize) {
  const caches = [];
  for (let page = 1; ; page += 1) {
    const { actions_caches: entries = [] } = await request(
      'GET',
      `/actions/caches?ref=${encodeURIComponent(CACHE_WARM_REF)}&per_page=${pageSize}&page=${page}`,
    );
    caches.push(...entries);
    if (entries.length < pageSize) return caches;
  }
}

export async function runCachePrune({ env = process.env, fetchImpl = fetch, pageSize = 100 } = {}) {
  const request = client({ env, fetchImpl });
  const runs = await request(
    'GET',
    `/actions/workflows/${CACHE_WARM_WORKFLOW}/runs?branch=dev&exclude_pull_requests=true&per_page=1`,
  );
  const decision = pruneDecision({
    latestRunId: runs?.workflow_runs?.[0]?.id ?? '',
    ref: env.GITHUB_REF,
    runId: env.GITHUB_RUN_ID ?? '',
  });
  if (!decision.prune) return { decision, deleted: [], gone: [], skipped: [] };

  const keep = Object.fromEntries(
    Object.entries(KEEP_ENV).map(([family, name]) => [family, env[name] ?? '']),
  );
  const { remove, skipped } = staleCacheEntries({
    caches: await listDevCaches(request, pageSize),
    keep,
  });
  const deleted = [];
  const gone = [];
  for (const cache of remove) {
    const answer = await request('DELETE', `/actions/caches/${cache.id}`, { allowNotFound: true });
    (answer === NOT_FOUND ? gone : deleted).push(cache);
  }
  return { decision, deleted, gone, skipped };
}

function summarize({ decision, deleted, gone, skipped }) {
  const lines = [
    '### Cache prune',
    `- decision: ${decision.reason}`,
    `- deleted_entries: ${deleted.length}`,
    `- already_gone_entries: ${gone.length}`,
    `- deleted_bytes: ${deleted.reduce((total, cache) => total + (cache.size_in_bytes ?? 0), 0)}`,
    ...deleted.map((cache) => `- deleted: ${cache.key}`),
    ...gone.map((cache) => `- already_gone: ${cache.key}`),
    ...skipped.map(({ family, reason }) => `- skipped_family: ${family} (${reason})`),
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    summarize(await runCachePrune());
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
