import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { config, proxy } from '@/proxy';
import { LOGIN_RETURN_PATH_ROOTS } from '@/screens/auth';

// Three lists kept by hand name the signed-in screens: the proxy's protected prefixes, its matcher and the login's
// allow list. A root missing from one either opens to a signed-out visitor or does not come back after the login. The
// allow list holds first segments, and two of its roots open without a login: the notices, and the help center, of
// which only the member's inquiries are protected.
describe('protected paths', () => {
  const matched = config.matcher
    .filter((entry) => entry.endsWith('/:path*'))
    .map((entry) => entry.slice(0, -'/:path*'.length));

  it('names the same roots in the matcher and the login allow list, but for the open notices', () => {
    const roots = matched.map((path) => `/${path.split('/')[1]}`);
    expect([...roots, '/notices'].sort()).toEqual([...LOGIN_RETURN_PATH_ROOTS].sort());
    expect(matched.filter((path) => path.split('/').length > 2)).toEqual(['/support/inquiries']);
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
