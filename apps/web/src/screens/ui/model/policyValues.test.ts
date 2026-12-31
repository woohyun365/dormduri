import {
  AUTH_KEPT_SESSION_DAYS,
  DISPLAY_IDENTITY_NICKNAME_CHANGE_INTERVAL_DAYS,
  DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH,
  DISPLAY_IDENTITY_NICKNAME_MIN_LENGTH,
} from '@repo/account-contract';
import { REGISTRATION_BLOCK_MAX_YEARS } from '@repo/safety-contract';
import { MATCH_REQUEST_VALID_DAYS } from '@repo/shared/match/contract';
import {
  APPEAL_DUE_DAYS,
  PRIVACY_REQUEST_DUE_DAYS,
  SUPPORT_SUBJECT_MAX_LENGTH,
} from '@repo/shared/support';
import { describe, expect, it } from 'vitest';

// The values the screens promise, as the policies set them. A change here is a change of policy: the documents named
// beside each value change with it, and so do the screens and the API, which read the same constants.
describe('the values the screens promise', () => {
  it.each([
    [
      'nickname change interval, profile-model PM-R21',
      DISPLAY_IDENTITY_NICKNAME_CHANGE_INTERVAL_DAYS,
      30,
    ],
    ['shortest nickname, profile-model', DISPLAY_IDENTITY_NICKNAME_MIN_LENGTH, 2],
    ['longest nickname, profile-model', DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH, 8],
    ['kept login, authentication AU-R16', AUTH_KEPT_SESSION_DAYS, 7],
    ['appeal answer, incident-enforcement', APPEAL_DUE_DAYS, 7],
    [
      'sign-up block after a withdrawal, incident-enforcement IE-R5',
      REGISTRATION_BLOCK_MAX_YEARS,
      3,
    ],
    ['privacy request, support-communication SC-R4', PRIVACY_REQUEST_DUE_DAYS, 10],
    ['inquiry title, support-communication SC-R8', SUPPORT_SUBJECT_MAX_LENGTH, 50],
    ['match request, matching-lifecycle', MATCH_REQUEST_VALID_DAYS, 5],
  ])('%s', (_name, value, promised) => {
    expect(value).toBe(promised);
  });
});
