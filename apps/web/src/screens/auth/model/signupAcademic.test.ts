import { describe, expect, it } from 'vitest';
import { getCollegeCatalog } from '@repo/profile-contract';
import {
  birthYearOptions,
  collegeOptions,
  firstAcademicError,
  validateSignupAcademic,
  withCampus,
} from './signupAcademic';
import { EMPTY_SIGNUP_ACCOUNT, MAX_SIGNUP_AGE_YEARS, MIN_SIGNUP_AGE_YEARS } from './signupAccount';
import { signupAcademicCopy } from './signupCopy';

const YEAR = 2026;
const filled = {
  ...EMPTY_SIGNUP_ACCOUNT,
  campus: 'CHUNCHEON',
  gender: 'F',
  collegeCode: collegeOptions('CHUNCHEON')[0]!.value,
  birthYear: YEAR - 22,
} as const;

describe('signup school information', () => {
  it('offers the colleges the campus has today, and none before a campus', () => {
    expect(collegeOptions(null)).toEqual([]);
    expect(collegeOptions('DOGYE').map((college) => college.value)).toEqual(
      getCollegeCatalog('DOGYE')
        .filter((college) => college.isActive)
        .map((college) => college.code),
    );
  });

  it('offers exactly the birth years of the ages signup takes, the youngest first', () => {
    const years = birthYearOptions(YEAR);
    expect(years[0]).toBe(YEAR - MIN_SIGNUP_AGE_YEARS);
    expect(years.at(-1)).toBe(YEAR - MAX_SIGNUP_AGE_YEARS);
    expect(years).toHaveLength(MAX_SIGNUP_AGE_YEARS - MIN_SIGNUP_AGE_YEARS + 1);
  });

  it('keeps a college only on a campus that has it', () => {
    expect(withCampus(filled, 'CHUNCHEON').collegeCode).toBe(filled.collegeCode);
    expect(withCampus(filled, 'SAMCHEOK')).toMatchObject({ campus: 'SAMCHEOK', collegeCode: null });
  });

  it('passes a filled step and names each field left open', () => {
    expect(validateSignupAcademic(filled, YEAR)).toEqual({});
    expect(validateSignupAcademic(EMPTY_SIGNUP_ACCOUNT, YEAR)).toEqual({
      campus: signupAcademicCopy.campusRequired,
      gender: signupAcademicCopy.genderRequired,
      collegeCode: signupAcademicCopy.collegeRequired,
      birthYear: signupAcademicCopy.birthYearRequired,
    });
  });

  it('refuses a college of another campus and a year out of the range', () => {
    expect(
      validateSignupAcademic({ ...filled, campus: 'DOGYE', birthYear: YEAR - 17 }, YEAR),
    ).toEqual({
      collegeCode: signupAcademicCopy.collegeUnavailable,
      birthYear: signupAcademicCopy.birthYearRequired,
    });
  });

  it('starts at the first field with an error in the order of the step', () => {
    expect(firstAcademicError({ birthYear: 'x', gender: 'y' })).toBe('gender');
    expect(firstAcademicError({})).toBeNull();
  });
});
