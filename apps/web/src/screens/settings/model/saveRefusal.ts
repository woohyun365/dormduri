import type {
  CurrentUserNicknameCheckRejectionReason,
  CurrentUserNicknameCheckResponse,
} from '@repo/account-contract';
import type { CorrectionBlock } from './profileRows';

type Refusal = { readonly code?: string };
export type NicknameRefusalReason = 'format' | 'taken' | 'notAllowed' | 'same';

const checkReasons: Readonly<
  Record<CurrentUserNicknameCheckRejectionReason, NicknameRefusalReason>
> = {
  INVALID_FORMAT: 'format',
  MODERATION_REJECTED: 'notAllowed',
  ALREADY_TAKEN: 'taken',
  SAME_AS_CURRENT: 'same',
};

export function nicknameCheckOutcome(answer: CurrentUserNicknameCheckResponse) {
  return answer.result === 'AVAILABLE'
    ? ({ status: 'available' } as const)
    : ({ status: 'rejected', error: checkReasons[answer.reason] } as const);
}

/**
 * Where a refused nickname change leaves the member: at the field with why, at the reason in the form's place (`locked`:
 * the 30 days or the season, which the member's values say with the date), or at a try that can be made again.
 */
export type NicknameSaveFailure =
  | { readonly kind: 'rejected'; readonly error: NicknameRefusalReason }
  | { readonly kind: 'locked' }
  | { readonly kind: 'failed' };

export function mapNicknameSaveRefusal({ code }: Refusal): NicknameSaveFailure {
  switch (code) {
    case 'INVALID_NICKNAME':
      return { kind: 'rejected', error: 'format' };
    case 'NICKNAME_MODERATION_REJECTED':
      return { kind: 'rejected', error: 'notAllowed' };
    case 'NICKNAME_ALREADY_TAKEN':
      return { kind: 'rejected', error: 'taken' };
    case 'NICKNAME_COOLDOWN_ACTIVE':
    case 'NICKNAME_LOCKED_BY_SEASON':
      return { kind: 'locked' };
    default:
      return { kind: 'failed' };
  }
}

const correctionBlocks: Readonly<Record<string, CorrectionBlock>> = {
  ACADEMIC_IDENTITY_LOCKED_BY_REGISTRATION: 'CURRENT_SEASON_REGISTRATION_LOCK',
  ACADEMIC_BIRTH_YEAR_LOCKED_AFTER_REGISTRATION: 'BIRTH_YEAR_LOCKED_AFTER_REGISTRATION',
  ACADEMIC_COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED: 'COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED',
  ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE: 'ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE',
  PROFILE_BASICS_GRANT_REQUIRED: 'OPERATOR_GRANT_REQUIRED',
  PROFILE_BASICS_LOCKED_BY_REGISTRATION: 'CURRENT_SEASON_REGISTRATION_LOCK',
};

/** What a correction page corrects. */
export type CorrectionField = 'college' | 'birthYear' | 'campus' | 'gender';

/** The same for a correction; only a picked college can be one the member cannot pick (`unavailable`). */
export type CorrectionSaveFailure =
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'blocked'; readonly reason: CorrectionBlock }
  | { readonly kind: 'failed' };

export function mapCorrectionSaveRefusal(
  field: CorrectionField,
  { code = '' }: Refusal,
): CorrectionSaveFailure {
  if ((field === 'college' || field === 'campus') && code === 'ACADEMIC_COLLEGE_UNAVAILABLE')
    return { kind: 'unavailable' };
  const reason = Object.hasOwn(correctionBlocks, code) ? correctionBlocks[code] : undefined;
  return reason ? { kind: 'blocked', reason } : { kind: 'failed' };
}
