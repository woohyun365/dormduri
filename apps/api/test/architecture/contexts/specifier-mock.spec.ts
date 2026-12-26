import { describe, expect, it, vi } from 'vitest';

import { badRequestError } from '#platform/http/api-error.js';
import { parseRequestBody } from '#platform/http/zod-request.js';

// zod-request.ts imports api-error.js with a relative path. The mock below names the same file with a # specifier.
vi.mock('#platform/http/api-error.js', () => ({
  badRequestError: vi.fn(() => new Error('mocked')),
}));

const rejecting = { safeParse: () => ({ success: false, error: { issues: [] } }) };

describe('vi.mock with a # specifier', () => {
  it('replaces the module for a file that imports it with a relative path', () => {
    expect(() => parseRequestBody(rejecting as never, {})).toThrow('mocked');
    expect(vi.isMockFunction(badRequestError)).toBe(true);
  });

  it('reads the real module through importActual', async () => {
    const actual = await vi.importActual<typeof import('#platform/http/api-error.js')>(
      '#platform/http/api-error.js',
    );

    expect(vi.isMockFunction(actual.badRequestError)).toBe(false);
  });
});
