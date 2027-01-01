import {
  AUTH_ACCOUNT_RESTRICTED_CODE,
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
  AUTH_RECONSENT_REQUIRED_CODE,
  AUTH_SESSION_IS_CURRENT_CODE,
  AUTH_SESSION_NOT_FOUND_CODE,
} from '@repo/account-contract';
import { describe, expect, it } from 'vitest';
import { newPasswordRefusalCopy } from '@/screens/ui/model/formCopy';
import { mapDeleteAccountRefusal } from './deleteAccount';
import { mapDeviceLogoutRefusal, mapOthersLogoutRefusal } from './devices';
import { mapPasswordChangeRefusal } from './passwordChange';

const reconsent = { status: 403, code: AUTH_RECONSENT_REQUIRED_CODE };

// What each refused account request means on its screen.
describe('mapPasswordChangeRefusal', () => {
  it('says a wrong current password at that field only', () => {
    expect(
      mapPasswordChangeRefusal({
        status: 400,
        code: 'AUTH_CURRENT_PASSWORD_INVALID',
        fieldErrors: { currentPassword: '현재 비밀번호가 올바르지 않습니다.' },
      }),
    ).toEqual({ kind: 'current-invalid' });
  });

  it.each([
    ['the session that ended', { status: 401, code: 'UNAUTHENTICATED' }],
    [
      'the reauthentication the service asks for',
      { status: 401, code: 'AUTH_REAUTHENTICATION_REQUIRED' },
    ],
  ])('asks to log in again for %s', (_name, refusal) => {
    expect(mapPasswordChangeRefusal(refusal)).toEqual({ kind: 'reauthenticate' });
  });

  it('sends a session that waits for reconsent to the reconsent screen', () => {
    expect(mapPasswordChangeRefusal(reconsent)).toEqual({ kind: 'reconsent' });
  });

  it.each([
    ['AUTH_PASSWORD_POLICY_VIOLATION', newPasswordRefusalCopy.policy],
    ['AUTH_PASSWORD_UNCHANGED', newPasswordRefusalCopy.unchanged],
    ['A_CODE_TO_COME', newPasswordRefusalCopy.policy],
  ])('puts the reason of %s at the new password', (code, newPassword) => {
    expect(
      mapPasswordChangeRefusal({
        status: 400,
        code,
        fieldErrors: { newPassword: '다른 비밀번호' },
      }),
    ).toEqual({ kind: 'refused', newPassword });
  });

  it('keeps the wait of the capacity and of too many changes, the plain server failure without one', () => {
    expect(
      mapPasswordChangeRefusal({
        status: 503,
        code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
        retryAfterSeconds: 4.2,
      }),
    ).toEqual({ kind: 'capacity', retryAfterSeconds: 5 });
    expect(
      mapPasswordChangeRefusal({
        status: 429,
        code: 'AUTH_CHANGE_PASSWORD_THROTTLED',
        retryAfterSeconds: 60,
      }),
    ).toEqual({ kind: 'throttled', retryAfterSeconds: 60 });
    expect(
      mapPasswordChangeRefusal({ status: 503, code: AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE }),
    ).toEqual({
      kind: 'server',
    });
    expect(mapPasswordChangeRefusal({ status: 502, code: 'BFF_UPSTREAM_SCHEMA_MISMATCH' })).toEqual(
      {
        kind: 'server',
      },
    );
  });
});

describe('mapDeviceLogoutRefusal', () => {
  it.each([AUTH_SESSION_NOT_FOUND_CODE, AUTH_SESSION_IS_CURRENT_CODE])(
    'takes the device off the list when the service answers %s',
    (code) => {
      expect(
        mapDeviceLogoutRefusal({ status: code === AUTH_SESSION_NOT_FOUND_CODE ? 404 : 409, code }),
      ).toEqual({
        kind: 'gone',
      });
    },
  );

  it('sends an ended session to the login and a reconsent wait to the reconsent screen', () => {
    expect(mapDeviceLogoutRefusal({ status: 401 })).toEqual({ kind: 'signed-out' });
    expect(mapDeviceLogoutRefusal(reconsent)).toEqual({ kind: 'reconsent' });
    expect(mapDeviceLogoutRefusal({ status: 500 })).toEqual({ kind: 'server' });
  });
});

describe('mapDeleteAccountRefusal', () => {
  it('says a wrong password at the field', () => {
    expect(
      mapDeleteAccountRefusal({ status: 400, code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH' }),
    ).toEqual({
      kind: 'wrong-password',
    });
  });

  it('blocks a member in the current season (409)', () => {
    expect(
      mapDeleteAccountRefusal({
        status: 409,
        code: 'ACCOUNT_DELETION_BLOCKED_BY_SEASON_PARTICIPATION',
      }),
    ).toEqual({ kind: 'season-blocked' });
  });

  it('keeps an operator check account that the service refused to delete on the screen with its reason (403)', () => {
    expect(
      mapDeleteAccountRefusal({
        status: 403,
        code: 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED',
      }),
    ).toEqual({ kind: 'synthetic' });
  });

  it.each([
    ['an earlier request removed the account', { status: 409, code: 'ACCOUNT_ALREADY_DELETED' }],
    [
      'the BFF could not read the accepted answer',
      { status: 502, code: 'BFF_UPSTREAM_SCHEMA_MISMATCH' },
    ],
    [
      'the client could not read the accepted answer',
      { status: 502, code: 'BFF_ACCEPTED_ANSWER_INVALID' },
    ],
  ])('says the account is gone when %s', (_name, refusal) => {
    expect(mapDeleteAccountRefusal(refusal)).toEqual({ kind: 'gone' });
  });

  it.each([
    ['a refusal whose body was not JSON', { status: 502, code: 'BFF_RESPONSE_INVALID' }],
    ['a session check that could not answer', { status: 502, code: 'AUTH_SESSION_UNAVAILABLE' }],
  ])('keeps the account and says the request failed for %s', (_name, refusal) => {
    expect(mapDeleteAccountRefusal(refusal)).toEqual({ kind: 'server' });
  });

  it('sends an ended session to the login and treats the rest as failures of the request', () => {
    expect(mapDeleteAccountRefusal({ status: 401 })).toEqual({ kind: 'signed-out' });
    expect(mapDeleteAccountRefusal({ status: 429, retryAfterSeconds: 30 })).toEqual({
      kind: 'throttled',
      retryAfterSeconds: 30,
    });
    expect(mapDeleteAccountRefusal(reconsent)).toEqual({ kind: 'server' });
    expect(mapDeleteAccountRefusal({ status: 502, code: 'BFF_UPSTREAM_UNAVAILABLE' })).toEqual({
      kind: 'server',
    });
  });
});

describe('mapOthersLogoutRefusal', () => {
  it('sends a session that ended to the login and one that waits for reconsent to the reconsent screen', () => {
    expect(mapOthersLogoutRefusal({ status: 401, code: 'UNAUTHENTICATED' })).toEqual({
      kind: 'signed-out',
    });
    expect(mapOthersLogoutRefusal(reconsent)).toEqual({ kind: 'reconsent' });
  });

  it.each([
    ['a capability it lacks', { status: 403, code: 'INSUFFICIENT_CAPABILITY' }],
    ['a service that failed', { status: 503, code: 'BFF_UPSTREAM_UNAVAILABLE' }],
    ['an answer that is not the contract', { status: 502, code: 'BFF_RESPONSE_INVALID' }],
  ])('keeps the list for another try after %s', (_name, refusal) => {
    expect(mapOthersLogoutRefusal(refusal)).toEqual({ kind: 'server' });
  });
});

// AU-R164: the account pages of a member suspended or banned while they were open go to the restriction's page.
describe('a restricted account', () => {
  const restricted = { status: 403, code: AUTH_ACCOUNT_RESTRICTED_CODE };

  it.each([
    ['the password change', mapPasswordChangeRefusal],
    ['one device logout', mapDeviceLogoutRefusal],
    ['the logout of the others', mapOthersLogoutRefusal],
    ['the deletion', mapDeleteAccountRefusal],
  ])('is its own outcome of %s', (_name, map) => {
    expect(map(restricted)).toEqual({ kind: 'restricted' });
  });
});
