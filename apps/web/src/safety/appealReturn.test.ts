import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from '@/proxy';
import { loginPathFor } from '@/screens/auth';
import { normalizeLoginRedirectTarget } from '@/screens/auth/login';
import { appealPath, reportAppealPath } from '@/screens/ui/model/servicePaths';

// A notice's id joins its kind and number with a dot (Owner RP8-Q2), and an appeal opened without a login comes back to
// the same record and kind.
describe('an appeal opened before the login', () => {
  it.each([
    appealPath('sanction.cm4x1', 'SANCTION'),
    appealPath('content-measure.cm4x2', 'TEMPORARY_RESTRICTION'),
    reportAppealPath('cm4x3'),
  ])('comes back to %s', async (path) => {
    expect(normalizeLoginRedirectTarget(path)).toBe(path);
    const byPage = new URL(loginPathFor(path), 'http://localhost');
    expect(byPage.searchParams.get('next')).toBe(path);

    const response = await proxy(new NextRequest(`http://localhost${path}`));
    const byProxy = new URL(response.headers.get('location') ?? '', 'http://localhost');
    expect(byProxy.pathname).toBe('/login');
    expect(normalizeLoginRedirectTarget(byProxy.searchParams.get('next'))).toBe(path);
  });
});
