import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CACHE_WARM_REF,
  CACHE_WARM_WORKFLOW,
  pruneDecision,
  runCachePrune,
  staleCacheEntries,
} from './github-actions-cache-prune.mjs';

const keep = {
  next: 'Linux-X64-next-lock2-config2',
  pnpm: 'Linux-X64-pnpm-store-lock2',
  typescript: 'Linux-X64-web-tsc-config2-source2',
};
const entry = (id, key, ref = CACHE_WARM_REF) => ({ id, key, ref, size_in_bytes: id });
const caches = [
  entry(1, 'Linux-X64-pnpm-store-lock1'),
  entry(2, 'Linux-X64-pnpm-store-lock2'),
  entry(3, 'Linux-X64-next-lock1-config1'),
  entry(4, 'Linux-X64-next-lock2-config2'),
  entry(5, 'Linux-X64-web-tsc-config2-source1'),
  entry(6, 'Linux-X64-web-tsc-config2-source2'),
  entry(7, 'node-cache-Linux-x64-pnpm-lock0'),
  entry(8, 'Linux-X64-pnpm-store-lock1', 'refs/pull/42/merge'),
  entry(9, 'Linux-X64-next-lock1-config1', 'refs/heads/main'),
  entry(10, 'Linux-X64-playwright-unrelated'),
];

test('selects only the earlier dev entries of each family and keeps the entry this run saved', () => {
  const { remove, skipped } = staleCacheEntries({ caches, keep });
  assert.deepEqual(
    remove.map(({ id }) => id),
    [1, 3, 5, 7],
  );
  assert.deepEqual(skipped, []);
});

test('leaves a pull request ref, another branch and an unknown family alone', () => {
  const { remove } = staleCacheEntries({ caches, keep });
  for (const id of [2, 4, 6, 8, 9, 10])
    assert.ok(!remove.some((cache) => cache.id === id), `${id}`);
});

test('keeps a family whole when its kept entry is not in the listing', () => {
  const withoutKeptNext = caches.filter(({ id }) => id !== 4);
  const { remove, skipped } = staleCacheEntries({ caches: withoutKeptNext, keep });
  assert.deepEqual(
    remove.map(({ id }) => id),
    [1, 5, 7],
  );
  assert.deepEqual(skipped, [{ family: 'next', reason: 'kept-entry-missing' }]);
});

test('a family without a kept key is not pruned', () => {
  const { remove } = staleCacheEntries({ caches, keep: { pnpm: keep.pnpm } });
  assert.deepEqual(
    remove.map(({ id }) => id),
    [1, 7],
  );
});

test('rejects a kept key that belongs to another family', () => {
  assert.throws(
    () => staleCacheEntries({ caches, keep: { ...keep, pnpm: keep.next } }),
    /kept pnpm key .* is a next cache key/u,
  );
});

test('prunes only from the dev ref when the run is the newest cache-warm run on dev', () => {
  assert.deepEqual(pruneDecision({ ref: CACHE_WARM_REF, runId: '101', latestRunId: 101 }), {
    prune: true,
    reason: 'run-is-latest',
  });
  // A re-run of an older run, or a run with a newer one queued behind it, leaves the pruning to the newer run.
  assert.deepEqual(pruneDecision({ ref: CACHE_WARM_REF, runId: '101', latestRunId: 102 }), {
    prune: false,
    reason: 'newer-run-exists',
  });
  // A manual dispatch from another branch deletes nothing.
  assert.deepEqual(pruneDecision({ ref: 'refs/heads/feature', runId: '101', latestRunId: 101 }), {
    prune: false,
    reason: 'not-dev-ref',
  });
  for (const ids of [
    { runId: '101', latestRunId: '' },
    { runId: '', latestRunId: 101 },
  ])
    assert.deepEqual(pruneDecision({ ref: CACHE_WARM_REF, ...ids }), {
      prune: false,
      reason: 'run-unknown',
    });
});

const RUNS_URL = `https://api.example.test/repos/owner/repo/actions/workflows/${CACHE_WARM_WORKFLOW}/runs?branch=dev&exclude_pull_requests=true&per_page=1`;

function fakeGithub({ latestRunId, pages, gone = [] }) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push(`${method} ${url}`);
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith(`/actions/workflows/${CACHE_WARM_WORKFLOW}/runs`)) {
      return Response.json({ workflow_runs: latestRunId ? [{ id: latestRunId }] : [] });
    }
    if (pathname.endsWith('/actions/caches') && method === 'GET') {
      const page = Number(searchParams.get('page'));
      return Response.json({ actions_caches: pages[page - 1] ?? [] });
    }
    if (method === 'DELETE') {
      const id = Number(pathname.split('/').at(-1));
      return new Response(null, { status: gone.includes(id) ? 404 : 204 });
    }
    return new Response('unexpected', { status: 500 });
  };
  return { calls, fetchImpl };
}

const env = (runId) => ({
  GITHUB_API_URL: 'https://api.example.test',
  GITHUB_REF: CACHE_WARM_REF,
  GITHUB_REPOSITORY: 'owner/repo',
  GITHUB_RUN_ID: runId,
  GITHUB_TOKEN: 'token',
  KEEP_NEXT_KEY: keep.next,
  KEEP_PNPM_STORE_KEY: keep.pnpm,
  KEEP_WEB_TSC_KEY: keep.typescript,
});

test('deletes the selected entries by id after listing every dev page', async () => {
  const pages = [caches.slice(0, 5), caches.slice(5)];
  const { calls, fetchImpl } = fakeGithub({ latestRunId: 101, pages });
  const result = await runCachePrune({ env: env('101'), fetchImpl, pageSize: 5 });

  // The decision reads the newest cache-warm run on dev, not the dev head: a dev push outside the path filter starts no
  // run, so this run stays the newest one and still prunes.
  assert.equal(calls[0], `GET ${RUNS_URL}`);
  assert.ok(!calls.some((call) => call.includes('/git/ref/')));
  assert.deepEqual(
    result.deleted.map(({ id }) => id),
    [1, 3, 5, 7],
  );
  assert.deepEqual(
    calls.filter((call) => call.startsWith('DELETE')),
    [1, 3, 5, 7].map(
      (id) => `DELETE https://api.example.test/repos/owner/repo/actions/caches/${id}`,
    ),
  );
  assert.ok(
    calls.includes(
      `GET https://api.example.test/repos/owner/repo/actions/caches?ref=${encodeURIComponent(CACHE_WARM_REF)}&per_page=5&page=2`,
    ),
  );
});

test('lists and deletes nothing when a newer cache-warm run exists on dev', async () => {
  const { calls, fetchImpl } = fakeGithub({ latestRunId: 102, pages: [caches] });
  const result = await runCachePrune({ env: env('101'), fetchImpl });

  assert.equal(result.decision.reason, 'newer-run-exists');
  assert.deepEqual(result.deleted, []);
  assert.deepEqual(calls, [`GET ${RUNS_URL}`]);
});

test('keeps deleting after an entry that is already gone', async () => {
  const { calls, fetchImpl } = fakeGithub({ latestRunId: 101, pages: [caches], gone: [1] });
  const result = await runCachePrune({ env: env('101'), fetchImpl });

  assert.deepEqual(
    result.gone.map(({ id }) => id),
    [1],
  );
  assert.deepEqual(
    result.deleted.map(({ id }) => id),
    [3, 5, 7],
  );
  assert.equal(calls.filter((call) => call.startsWith('DELETE')).length, 4);
});
