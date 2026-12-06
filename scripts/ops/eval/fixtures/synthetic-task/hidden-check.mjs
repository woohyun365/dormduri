// Hidden test of the synthetic eval task. The runner copies it into the trial copy after the executor ends and runs it
// from the copy root; exit 0 = solved.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const { total } = await import(pathToFileURL(resolve('src/total.mjs')).href);
assert.equal(total([1, 2, 3]), 6);
assert.equal(total([]), 0);
assert.equal(total([5]), 5);
