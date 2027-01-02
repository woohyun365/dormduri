import { describe, expect, it } from 'vitest';
import { profileSections, type ProfileAccount } from './profileRows';

const account: ProfileAccount = {
  nickname: '새벽의룸메',
  nicknameLock: { kind: 'open' },
  campus: '춘천',
  gender: '여성',
  college: 'IT대',
  birthYear: 2005,
  collegeBlock: null,
  birthYearBlock: null,
};

const rowsOf = (values: ProfileAccount | 'reading' | null) =>
  Object.fromEntries(
    profileSections(values)
      .flatMap(({ rows }) => rows)
      .map((row) => [row.key, row]),
  );

// Every row either opens its page or says why its value cannot change (Owner 2026-12-29).
describe('the rows of the profile', () => {
  it('locks only the campus and the gender while the member can change the rest', () => {
    const rows = rowsOf(account);
    const support = { reason: '고객센터에 문의하면 바꿀 수 있어요.', ask: true };
    expect(rows.campus?.lock).toEqual(support);
    expect(rows.gender?.lock).toEqual(support);
    for (const key of ['nickname', 'college', 'birthYear']) {
      expect(rows[key]?.lock, key).toBeUndefined();
      expect(rows[key]?.href, key).toBeDefined();
    }
  });

  it('gives the way to the help center only for a reason it can lift', () => {
    const season = { reason: '시즌 등록 중에는 바꿀 수 없어요.' };
    const registered = rowsOf({
      ...account,
      nicknameLock: { kind: 'season' },
      collegeBlock: 'CURRENT_SEASON_REGISTRATION_LOCK',
      birthYearBlock: 'CURRENT_SEASON_REGISTRATION_LOCK',
    });
    expect(registered.nickname?.lock).toEqual(season);
    expect(registered.college?.lock).toEqual(season);
    expect(registered.birthYear?.lock).toEqual(season);

    const after = rowsOf({
      ...account,
      nicknameLock: { kind: 'cooldown', until: '2027-01-14' },
      collegeBlock: 'COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED',
      birthYearBlock: 'BIRTH_YEAR_LOCKED_AFTER_REGISTRATION',
    });
    expect(after.nickname?.lock).toEqual({ reason: '1월 14일부터 다시 바꿀 수 있어요.' });
    expect(after.college?.lock?.ask).toBe(true);
    expect(after.birthYear?.lock?.ask).toBe(true);
    expect([after.nickname, after.college, after.birthYear].map((row) => row?.href)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);

    const noCycle = rowsOf({ ...account, collegeBlock: 'ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE' });
    expect(noCycle.college?.lock?.reason).toBeTruthy();
    expect(noCycle.college?.lock?.ask).toBeUndefined();
  });

  it('opens the campus and the gender only with a chance, which the season holds', () => {
    const open = rowsOf({ ...account, campusBlock: null, genderBlock: 'OPERATOR_GRANT_REQUIRED' });
    expect(open.campus).toMatchObject({ href: '/me/profile/campus' });
    expect(open.campus?.lock).toBeUndefined();
    expect(open.gender?.href).toBeUndefined();
    expect(open.gender?.lock).toEqual({
      reason: '고객센터에 문의하면 바꿀 수 있어요.',
      ask: true,
    });

    const held = rowsOf({ ...account, genderBlock: 'CURRENT_SEASON_REGISTRATION_LOCK' });
    expect(held.gender?.lock).toEqual({ reason: '시즌 등록 중에는 바꿀 수 없어요.' });
    expect(rowsOf({ ...account, genderBlock: null }).gender?.href).toBe('/me/profile/gender');
  });

  it('opens the pages of what may change while the member is read and after that failed', () => {
    for (const values of ['reading', null] as const) {
      const rows = rowsOf(values);
      const value = values === null ? undefined : null;
      expect(rows.college).toMatchObject({ value, href: '/me/profile/college' });
      expect(rows.campus?.lock).toBeDefined();
    }
  });
});
