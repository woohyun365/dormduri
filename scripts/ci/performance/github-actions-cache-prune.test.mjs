import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CACHE_WARM_REF,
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

test('prunes only from the dev ref when the run commit is still the dev head', () => {
  assert.deepEqual(pruneDecision({ ref: CACHE_WARM_REF, runSha: 'a', devHeadSha: 'a' }), {
    prune: true,
    reason: 'run-is-dev-head',
  });
  // An overlapping earlier run, or a re-run of one, finds a newer dev head.
  assert.deepEqual(pruneDecision({ ref: CACHE_WARM_REF, runSha: 'a', devHeadSha: 'b' }), {
    prune: false,
    reason: 'dev-head-moved',
  });
  // A manual dispatch from another branch deletes nothing.
  assert.deepEqual(pruneDecision({ ref: 'refs/heads/feature', runSha: 'a', devHeadSha: 'a' }), {
    prune: false,
    reason: 'not-dev-ref',
  });
  assert.deepEqual(pruneDecision({ ref: CACHE_WARM_REF, runSha: 'a', devHeadSha: '' }), {
    prune: false,
    reason: 'dev-head-unknown',
  });
});

function fakeGithub({ devHeadSha, pages }) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push(`${method} ${url}`);
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith('/git/ref/heads/dev')) {
      return Response.json({ object: { sha: devHeadSha } });
    }
    if (pathname.endsWith('/actions/caches') && method === 'GET') {
      const page = Number(searchParams.get('page'));
      return Response.json({ actions_caches: pages[page - 1] ?? [] });
    }
    if (method === 'DELETE') return new Response(null, { status: 204 });
    return new Response('unexpected', { status: 500 });
  };
  return { calls, fetchImpl };
}

const env = (sha) => ({
  GITHUB_API_URL: 'https://api.example.test',
  GITHUB_REF: CACHE_WARM_REF,
  GITHUB_REPOSITORY: 'owner/repo',
  GITHUB_SHA: sha,
  GITHUB_TOKEN: 'token',
  KEEP_NEXT_KEY: keep.next,
  KEEP_PNPM_STORE_KEY: keep.pnpm,
  KEEP_WEB_TSC_KEY: keep.typescript,
});

test('deletes the selected entries by id after listing every dev page', async () => {
  const pages = [caches.slice(0, 5), caches.slice(5)];
  const { calls, fetchImpl } = fakeGithub({ devHeadSha: 'a', pages });
  const result = await runCachePrune({ env: env('a'), fetchImpl, pageSize: 5 });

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

test('lists and deletes nothing when the dev head moved', async () => {
  const { calls, fetchImpl } = fakeGithub({ devHeadSha: 'b', pages: [caches] });
  const result = await runCachePrune({ env: env('a'), fetchImpl });

  assert.equal(result.decision.reason, 'dev-head-moved');
  assert.deepEqual(result.deleted, []);
  assert.deepEqual(calls, ['GET https://api.example.test/repos/owner/repo/git/ref/heads/dev']);
});
