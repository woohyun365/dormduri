import {
  academicIdentityEditUnavailableReasonSchema,
  profileBasicsEditBlockSchema,
  currentUserNicknameCheckRejectionReasonSchema,
} from '@repo/account-contract';
import { describe, expect, it } from 'vitest';
import {
  mapCorrectionSaveRefusal,
  mapNicknameSaveRefusal,
  nicknameCheckOutcome,
} from './saveRefusal';
import { correctionCopy, nicknameCopy } from './settingsCopy';

// Where a refusal leaves the member: at the field, at the reason in the form's place, or at a try that can be made again.
describe('save refusals', () => {
  it('has words for every reason of the nickname check', () => {
    expect(nicknameCheckOutcome({ result: 'AVAILABLE' })).toEqual({ status: 'available' });
    const errors = currentUserNicknameCheckRejectionReasonSchema.options.map((reason) => {
      const outcome = nicknameCheckOutcome({ result: 'REJECTED', reason });
      return outcome.status === 'rejected' ? outcome.error : null;
    });
    expect(errors).toEqual(['format', 'notAllowed', 'taken', 'same']);
    for (const error of errors) expect(nicknameCopy.errors).toHaveProperty(error ?? '');
  });

  it.each([
    ['INVALID_NICKNAME', { kind: 'rejected', error: 'format' }],
    ['NICKNAME_MODERATION_REJECTED', { kind: 'rejected', error: 'notAllowed' }],
    ['NICKNAME_ALREADY_TAKEN', { kind: 'rejected', error: 'taken' }],
    ['NICKNAME_COOLDOWN_ACTIVE', { kind: 'locked' }],
    ['NICKNAME_LOCKED_BY_SEASON', { kind: 'locked' }],
    ['NICKNAME_MODERATION_UNAVAILABLE', { kind: 'failed' }],
    [undefined, { kind: 'failed' }],
  ])('puts a nickname change refused as %s at %o', (code, failure) => {
    expect(mapNicknameSaveRefusal({ code })).toEqual(failure);
  });

  it.each([
    ['ACADEMIC_IDENTITY_LOCKED_BY_REGISTRATION', 'CURRENT_SEASON_REGISTRATION_LOCK'],
    ['ACADEMIC_BIRTH_YEAR_LOCKED_AFTER_REGISTRATION', 'BIRTH_YEAR_LOCKED_AFTER_REGISTRATION'],
    ['ACADEMIC_COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED', 'COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED'],
    ['ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE', 'ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE'],
  ])('puts a correction refused as %s at the reason %s', (code, reason) => {
    expect(mapCorrectionSaveRefusal('college', { code })).toEqual({ kind: 'blocked', reason });
  });

  it('asks for another college only where a college is picked', () => {
    const code = 'ACADEMIC_COLLEGE_UNAVAILABLE';
    expect(mapCorrectionSaveRefusal('college', { code })).toEqual({ kind: 'unavailable' });
    expect(mapCorrectionSaveRefusal('birthYear', { code })).toEqual({ kind: 'failed' });
  });

  it.each([
    ['PROFILE_BASICS_GRANT_REQUIRED', 'OPERATOR_GRANT_REQUIRED'],
    ['PROFILE_BASICS_LOCKED_BY_REGISTRATION', 'CURRENT_SEASON_REGISTRATION_LOCK'],
  ])('reads %s of a campus or a gender as the reason it is held', (code, reason) => {
    for (const field of ['campus', 'gender'] as const) {
      expect(mapCorrectionSaveRefusal(field, { code })).toEqual({ kind: 'blocked', reason });
    }
  });

  it.each([undefined, 'INTERNAL', 'constructor', '__proto__'])(
    'leaves a correction refused as %s to another try',
    (code) => {
      expect(mapCorrectionSaveRefusal('college', { code })).toEqual({ kind: 'failed' });
    },
  );

  it('has words for every reason a value is held', () => {
    expect(Object.keys(correctionCopy.blocked).sort()).toEqual(
      [
        ...new Set([
          ...academicIdentityEditUnavailableReasonSchema.options,
          ...profileBasicsEditBlockSchema.options,
        ]),
      ].sort(),
    );
  });
});
