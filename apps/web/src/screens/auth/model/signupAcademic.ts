import {
  isCollegeAvailableForCampus,
  profileBirthYearSchema,
  type Campus,
} from '@repo/profile-contract';
import { GENDER_OPTIONS, birthYearOptions, collegeOptions } from '../../ui/model/academicOptions';
import type { SignupAccountData } from './signupAccount';
import { signupAcademicCopy } from './signupCopy';

export type SignupAcademicField = 'campus' | 'gender' | 'collegeCode' | 'birthYear';
export type SignupAcademicErrors = Partial<Record<SignupAcademicField, string>>;

export { GENDER_OPTIONS, birthYearOptions, collegeOptions };

/** The account data after another campus: a college the new campus does not have is dropped. */
export function withCampus(data: SignupAccountData, campus: Campus): SignupAccountData {
  const keepsCollege =
    data.collegeCode !== null && isCollegeAvailableForCampus(campus, data.collegeCode);
  return { ...data, campus, collegeCode: keepsCollege ? data.collegeCode : null };
}

/** What is missing or not allowed on the school step, by field. */
export function validateSignupAcademic(
  data: SignupAccountData,
  currentYear: number,
): SignupAcademicErrors {
  const errors: SignupAcademicErrors = {};
  if (!data.campus) errors.campus = signupAcademicCopy.campusRequired;
  if (!data.gender) errors.gender = signupAcademicCopy.genderRequired;
  if (!data.collegeCode) {
    errors.collegeCode = signupAcademicCopy.collegeRequired;
  } else if (data.campus && !isCollegeAvailableForCampus(data.campus, data.collegeCode)) {
    errors.collegeCode = signupAcademicCopy.collegeUnavailable;
  }
  if (
    data.birthYear === null ||
    !birthYearOptions(currentYear).includes(data.birthYear) ||
    !profileBirthYearSchema.safeParse(data.birthYear).success
  ) {
    errors.birthYear = signupAcademicCopy.birthYearRequired;
  }
  return errors;
}

/** The first field with an error in the order the step shows them. */
export function firstAcademicError(errors: SignupAcademicErrors): SignupAcademicField | null {
  const order: SignupAcademicField[] = ['campus', 'gender', 'collegeCode', 'birthYear'];
  return order.find((field) => errors[field]) ?? null;
}
