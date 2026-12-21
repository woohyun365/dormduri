import { getCollegeCatalog, type Campus, type CollegeCode } from '@repo/profile-contract';

// The campus, gender, college and birth year a member picks at signup and reads or corrects on the profile pages.
export const CAMPUS_NAMES: Readonly<Record<Campus, string>> = {
  CHUNCHEON: '춘천',
  SAMCHEOK: '삼척',
  DOGYE: '도계',
};

export const CAMPUS_OPTIONS: { value: Campus; label: string }[] = [
  { value: 'CHUNCHEON', label: `${CAMPUS_NAMES.CHUNCHEON}캠퍼스` },
  { value: 'SAMCHEOK', label: `${CAMPUS_NAMES.SAMCHEOK}캠퍼스` },
  { value: 'DOGYE', label: `${CAMPUS_NAMES.DOGYE}캠퍼스` },
];

export const GENDER_OPTIONS = [
  { value: 'M', label: '남성' },
  { value: 'F', label: '여성' },
] as const;

/** The ages the birth year choices cover, at signup and at the correction (PM-R57). */
export const MIN_SELECTABLE_AGE_YEARS = 18;
export const MAX_SELECTABLE_AGE_YEARS = 30;

/** The colleges a member of the campus can pick today. */
export function collegeOptions(campus: Campus | null): { value: CollegeCode; label: string }[] {
  if (!campus) return [];
  return getCollegeCatalog(campus)
    .filter((college) => college.isActive)
    .map((college) => ({ value: college.code, label: college.nameKo }));
}

/** The birth years a member can pick in `currentYear`, the youngest first. */
export function birthYearOptions(currentYear: number): number[] {
  const youngest = currentYear - MIN_SELECTABLE_AGE_YEARS;
  return Array.from(
    { length: MAX_SELECTABLE_AGE_YEARS - MIN_SELECTABLE_AGE_YEARS + 1 },
    (_, at) => youngest - at,
  );
}
