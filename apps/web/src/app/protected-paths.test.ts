import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { config, proxy } from '@/proxy';
import { LOGIN_RETURN_PATH_ROOTS } from '@/screens/auth';

// Three lists kept by hand name the signed-in screens: the proxy's protected prefixes, its matcher and the login's
// allow list. A root missing from one either opens to a signed-out visitor or does not come back after the login.
describe('protected paths', () => {
  const matched = config.matcher
    .filter((entry) => entry.endsWith('/:path*'))
    .map((entry) => entry.slice(0, -'/:path*'.length));

  it('names the same roots in the matcher and the login allow list', () => {
    expect([...matched].sort()).toEqual([...LOGIN_RETURN_PATH_ROOTS].sort());
  });

  it.each(matched)('sends a signed-out visitor of %s to the login', async (root) => {
    const response = await proxy(new NextRequest(`http://localhost${root}/below`));

    const location = new URL(response.headers.get('location') ?? '');
    expect([location.pathname, location.searchParams.get('next')]).toEqual([
      '/login',
      `${root}/below`,
    ]);
  });
});
