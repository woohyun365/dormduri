import { AuthSecurityEventType } from '@repo/database/enums';
import { describe, expect, it } from 'vitest';
import { MEMBER_ACTIVITY_EVENT_TYPES } from './member-activity.policy.js';

describe('MEMBER_ACTIVITY_EVENT_TYPES', () => {
  it('takes a signup, a login and a kept login, and nothing a member did not do', () => {
    expect([...MEMBER_ACTIVITY_EVENT_TYPES].sort()).toEqual([
      'ACCOUNT_SIGNUP_SUCCEEDED',
      'LOGIN_SUCCESS',
      'SESSION_REFRESH_SUCCESS',
    ]);
  });

  it('names only event types of the database', () => {
    const known: readonly string[] = Object.values(AuthSecurityEventType);
    expect(MEMBER_ACTIVITY_EVENT_TYPES.filter((type) => !known.includes(type))).toEqual([]);
  });
});
