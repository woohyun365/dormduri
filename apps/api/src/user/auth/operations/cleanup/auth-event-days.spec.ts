import { describe, expect, it } from 'vitest';
import { AUTH_EVENT_MAX_DAYS } from '@repo/shared/backoffice';
import { AUTH_SECURITY_EVENT_RETENTION_DAYS } from '#compliance/retention/catalogue/retention-periods.js';

// The operator screens say how far back the sign-in records go. `retention-periods.ts` imports nothing, so the two
// numbers are held together here.
describe('the sign-in records', () => {
  it('are kept as long as the operator screens say', () => {
    expect(AUTH_SECURITY_EVENT_RETENTION_DAYS).toBe(AUTH_EVENT_MAX_DAYS);
  });
});
