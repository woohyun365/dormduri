#!/usr/bin/env node

import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { cacheFamily } from './github-actions-resource-inventory.mjs';

// The cache-warm workflow (.github/workflows/cache-warm.yml) saves every cache family on this ref only. After it saves,
// this script deletes the earlier dev entries of each family so the repository cache stays inside its limit by rule
// instead of by GitHub's least-recently-accessed eviction (docs/architecture/platform/monorepo-ci.md "Build와 cache 경계").
export const CACHE_WARM_REF = 'refs/heads/dev';

// The cache-warm job outputs, one kept key per family.
const KEEP_ENV = {
  next: 'KEEP_NEXT_KEY',
  pnpm: 'KEEP_PNPM_STORE_KEY',
  typescript: 'KEEP_WEB_TSC_KEY',
};

// Runs never overlap (the workflow concurrency group), so the dev head run holds the newest entries. A run whose commit
// is no longer the dev head (an earlier run or a re-run of one) deletes nothing: a later run of a newer dev commit, or the
// 7-day unaccessed expiry, removes the earlier entries.
export function pruneDecision({ ref, runSha, devHeadSha }) {
  if (ref !== CACHE_WARM_REF) return { prune: false, reason: 'not-dev-ref' };
  if (!devHeadSha) return { prune: false, reason: 'dev-head-unknown' };
  if (runSha !== devHeadSha) return { prune: false, reason: 'dev-head-moved' };
  return { prune: true, reason: 'run-is-dev-head' };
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

function client({ env, fetchImpl }) {
  const api = (env.GITHUB_API_URL ?? 'https://api.github.com').replace(/\/$/u, '');
  const repository = env.GITHUB_REPOSITORY;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository ?? '')) {
    throw new TypeError('GITHUB_REPOSITORY must be owner/name');
  }
  if (!env.GITHUB_TOKEN) throw new TypeError('GITHUB_TOKEN is required');
  return async (method, path) => {
    const response = await fetchImpl(`${api}/repos/${repository}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      method,
    });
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
  const head = await request('GET', '/git/ref/heads/dev');
  const decision = pruneDecision({
    devHeadSha: head?.object?.sha ?? '',
    ref: env.GITHUB_REF,
    runSha: env.GITHUB_SHA,
  });
  if (!decision.prune) return { decision, deleted: [], skipped: [] };

  const keep = Object.fromEntries(
    Object.entries(KEEP_ENV).map(([family, name]) => [family, env[name] ?? '']),
  );
  const { remove, skipped } = staleCacheEntries({
    caches: await listDevCaches(request, pageSize),
    keep,
  });
  for (const cache of remove) await request('DELETE', `/actions/caches/${cache.id}`);
  return { decision, deleted: remove, skipped };
}

function summarize({ decision, deleted, skipped }) {
  const lines = [
    '### Cache prune',
    `- decision: ${decision.reason}`,
    `- deleted_entries: ${deleted.length}`,
    `- deleted_bytes: ${deleted.reduce((total, cache) => total + (cache.size_in_bytes ?? 0), 0)}`,
    ...deleted.map((cache) => `- deleted: ${cache.key}`),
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
