import type { Campus, CollegeCode } from '@repo/profile-contract';

/** The ages signup takes, counted in birth years from the current year. */
export const MIN_SIGNUP_AGE_YEARS = 18;
export const MAX_SIGNUP_AGE_YEARS = 30;

export interface SignupAccountData {
  nickname: string;
  password: string;
  passwordConfirm: string;
  gender: 'M' | 'F' | null;
  campus: Campus | null;
  collegeCode: CollegeCode | null;
  birthYear: number | null;
}

export const EMPTY_SIGNUP_ACCOUNT: SignupAccountData = {
  nickname: '',
  password: '',
  passwordConfirm: '',
  gender: null,
  campus: null,
  collegeCode: null,
  birthYear: null,
};
