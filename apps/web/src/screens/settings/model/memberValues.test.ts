import { describe, expect, it } from 'vitest';
import { makeCurrentUser } from '@/test/current-user';
import {
  academicBlock,
  collegeName,
  nextNicknameChange,
  nicknameLock,
  toMeSummary,
  toProfileAccount,
  toSettingsAccount,
} from './memberValues';
import { profileSections } from './profileRows';
import { settingsCopy } from './settingsCopy';
import { settingsRows, thisDeviceRows } from './settingsRows';

// What the pages say about the member, from the values GET /api/users/me answers.
describe('member values', () => {
  it('counts 30 days from the last nickname change and names the Korean day', () => {
    // 2026-12-01 00:30 in Korea is still November 30 in UTC.
    expect(nextNicknameChange('2026-11-30T15:30:00.000Z')).toBe('2026-12-31');
    expect(nextNicknameChange('2026-11-30T14:30:00.000Z')).toBe('2026-12-30');
  });

  it('says the season holds the nickname before the 30 days, and the day the 30 days end', () => {
    const changed = { nicknameChangedAt: '2026-12-01T03:00:00.000Z' };
    const lockOf = (reasons: ('CURRENT_SEASON_REGISTRATION_LOCK' | 'NICKNAME_COOLDOWN_ACTIVE')[]) =>
      nicknameLock(
        makeCurrentUser({
          displayIdentity: changed,
          capabilities: { displayIdentityEditUnavailableReasons: reasons },
        }),
      );

    expect(lockOf([])).toEqual({ kind: 'open' });
    expect(lockOf(['NICKNAME_COOLDOWN_ACTIVE'])).toEqual({ kind: 'cooldown', until: '2026-12-31' });
    expect(lockOf(['NICKNAME_COOLDOWN_ACTIVE', 'CURRENT_SEASON_REGISTRATION_LOCK'])).toEqual({
      kind: 'season',
    });
  });

  it('gives each academic value only the reasons that hold it', () => {
    const member = makeCurrentUser({
      capabilities: {
        academicIdentityEditUnavailableReasons: [
          'BIRTH_YEAR_LOCKED_AFTER_REGISTRATION',
          'COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED',
        ],
      },
    });

    expect(academicBlock('college', member)).toBe('COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED');
    expect(academicBlock('birthYear', member)).toBe('BIRTH_YEAR_LOCKED_AFTER_REGISTRATION');
    expect(academicBlock('college', makeCurrentUser())).toBeNull();
    const locked = makeCurrentUser({
      capabilities: {
        academicIdentityEditUnavailableReasons: ['CURRENT_SEASON_REGISTRATION_LOCK'],
      },
    });
    expect([academicBlock('college', locked), academicBlock('birthYear', locked)]).toEqual([
      'CURRENT_SEASON_REGISTRATION_LOCK',
      'CURRENT_SEASON_REGISTRATION_LOCK',
    ]);
  });

  it('turns the codes into the names the pages show', () => {
    const member = makeCurrentUser({ user: { nickname: '옛 이름' } });

    expect(toSettingsAccount(member)).toEqual({ email: 'member@example.com' });
    // The nickname of the display identity is the one others see.
    expect(toMeSummary(member)).toEqual({ nickname: '곰두리', campus: '춘천', college: 'IT대' });
    expect(toProfileAccount(member)).toEqual({
      nickname: '곰두리',
      nicknameLock: { kind: 'open' },
      campus: '춘천',
      college: 'IT대',
      gender: '여성',
      birthYear: 2004,
      collegeBlock: null,
      birthYearBlock: null,
    });
    expect(collegeName('SAMCHEOK', 'CHUNCHEON_IT')).toBe('CHUNCHEON_IT');
  });

  it('counts the devices, names the one in use and leaves them out of the hub when they were not read', () => {
    const device = (id: string, deviceName: string, current: boolean) => ({
      id,
      clientKind: 'WEB' as const,
      deviceName,
      createdAt: '2026-12-01T03:00:00.000Z',
      lastUsedAt: '2026-12-01T03:00:00.000Z',
      current,
    });
    const devices = [device('a', 'Safari · iOS', false), device('b', 'Chrome · macOS', true)];
    const read = toSettingsAccount(makeCurrentUser(), undefined, devices);

    expect(read.devices).toEqual({ count: 2, current: 'Chrome · macOS' });
    expect(thisDeviceRows(read).map(({ value }) => value)).toEqual(['Chrome · macOS']);
    expect(settingsRows(read).pages.at(-1)?.value).toBe(settingsCopy.values.devices(2));

    const failed = toSettingsAccount(makeCurrentUser());
    expect(thisDeviceRows(failed)).toEqual([]);
    expect(settingsRows(failed).pages.at(-1)).toMatchObject({ value: undefined });
    expect(thisDeviceRows('reading').map(({ value }) => value)).toEqual([null]);
  });

  it('opens a correction from the profile only while nothing holds the value', () => {
    const academicRows = (member = makeCurrentUser()) =>
      Object.fromEntries(
        (profileSections(toProfileAccount(member))[1]?.rows ?? []).map(({ key, href }) => [
          key,
          href,
        ]),
      );

    expect(academicRows()).toEqual({
      campus: undefined,
      gender: undefined,
      college: '/me/profile/college',
      birthYear: '/me/profile/birth-year',
    });
    expect(
      academicRows(
        makeCurrentUser({
          capabilities: {
            academicIdentityEditUnavailableReasons: ['CURRENT_SEASON_REGISTRATION_LOCK'],
          },
        }),
      ),
    ).toMatchObject({ college: undefined, birthYear: undefined });
  });
});
