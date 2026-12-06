import type { Campus } from '@repo/account-contract';
import type { CollegeCode } from '@repo/profile-contract';

export interface SignupAccountData {
  nickname: string;
  password: string;
  passwordConfirm: string;
  gender: 'M' | 'F' | null;
  campus: Campus | null;
  collegeCode: CollegeCode | null;
  birthYear: number | null;
}
