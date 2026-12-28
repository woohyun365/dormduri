import { describe, expect, it } from 'vitest';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { informalSentences } from '@/screens/ui/test-support/userCopyChecks';
import { buildVersion } from './buildVersion';
import { meRows } from './meRows';
import { aboutCopy, nicknameCopy, recoveryEmailCopy } from './settingsCopy';
import { settingsSections } from './settingsRows';

describe('buildVersion', () => {
  it('shows the first letters of the commit and words for a build of our own', () => {
    expect(buildVersion('afe0bb20'.repeat(5))).toBe('afe0bb2');
    for (const release of [undefined, '', 'local-rehearsal', 'afe0bb20', `${'g'.repeat(40)}`]) {
      expect(buildVersion(release)).toBe(aboutCopy.developmentVersion);
    }
  });
});

describe('the member hub rows', () => {
  it('opens the blocks and the data request, an inquiry of the personal data kind', () => {
    expect(meRows.map(({ key, href }) => [key, href])).toEqual([
      ['blocks', servicePaths.blocks],
      ['request', `${servicePaths.newInquiry}?category=PRIVACY_REQUEST`],
    ]);
  });
});

describe('the settings hub rows', () => {
  it('opens every page before the member is read and leaves only the value out', () => {
    const hrefs = (email: string | null) =>
      settingsSections(email === null ? null : { email }).map((section) =>
        section.rows.map((row) => row.href),
      );
    expect(hrefs(null)).toEqual([
      [
        undefined,
        '/account/password',
        '/settings/recovery-email',
        '/account/devices',
        '/account/delete',
      ],
      ['/terms', '/privacy'],
      ['/settings/about'],
    ]);
    expect(hrefs('member@example.com')).toEqual(hrefs(null));
    expect(settingsSections(null)[0]?.rows[0]?.value).toBeUndefined();
  });
});

describe('the nickname question', () => {
  it.each([
    ['감자두리', "'감자두리'로"],
    ['달', "'달'로"],
    ['곰', "'곰'으로"],
    ['bear', "'bear'(으)로"],
  ])('ends %s with the right particle', (next, words) => {
    expect(nicknameCopy.confirm.detail(next)).toContain(words);
  });
});

describe('the consent to a recovery email', () => {
  it('is formal', () => {
    const { check, hint } = recoveryEmailCopy.consent;

    expect(informalSentences([check.replace('(선택)', ''), hint])).toEqual([]);
  });
});
