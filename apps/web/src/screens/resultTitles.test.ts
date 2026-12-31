import { describe, expect, it } from 'vitest';
import * as deletion from './account/model/deleteCopy';
import * as devices from './account/model/devicesCopy';
import * as passwordChange from './account/model/passwordChangeCopy';
import * as login from './auth/model/loginCopy';
import * as passwordReset from './auth/model/passwordResetCopy';
import * as reconsent from './auth/model/reconsentCopy';
import * as signup from './auth/model/signupCopy';
import * as notices from './notices/model/noticeCopy';
import * as notifications from './notifications/model/notificationCopy';
import * as safety from './safety/model/safetyCopy';
import * as settings from './settings/model/settingsCopy';
import * as support from './support/model/supportCopy';
import { activityCopy } from './ui/model/activityCopy';
import { connectionCopy } from './ui/model/connectionCopy';
import * as emailCode from './ui/model/emailCodeCopy';
import * as restrictedPage from './ui/model/restrictedPageCopy';

// A notice is a title with the lines under it, `{ title, detail }`. Its title is a heading, so it ends without a
// full stop, in every shape of notice (Owner 2026-12-31). A loading line has no detail and stays a sentence.
function noticeTitles(value: unknown, path: string): [string, string][] {
  if (typeof value !== 'object' || value === null) return [];
  const own: [string, string][] =
    'title' in value && 'detail' in value && typeof value.title === 'string'
      ? [[path, value.title]]
      : [];
  return [
    ...own,
    ...Object.entries(value).flatMap(([key, inner]) => noticeTitles(inner, `${path}.${key}`)),
  ];
}

const titles = Object.entries({
  deletion,
  devices,
  passwordChange,
  login,
  passwordReset,
  reconsent,
  signup,
  notices,
  notifications,
  safety,
  settings,
  support,
  emailCode,
  restrictedPage,
}).flatMap(([name, copy]) => noticeTitles({ ...copy }, name));

describe('notice titles', () => {
  it('finds the notices of every screen', () => {
    const screens = new Set(titles.map(([path]) => path.split('.')[0]));
    expect(screens.size).toBeGreaterThanOrEqual(12);
  });

  it.each(titles)('%s ends without a full stop', (_path, title) => {
    expect(title).not.toMatch(/\.$/);
  });

  it.each(['noOthers', 'gone'] as const)('devicesCopy.%s ends without a full stop', (title) => {
    expect(devices.devicesCopy[title]).not.toMatch(/\.$/);
  });

  // A short line that stands alone, the grey words of an empty field and the words of the connection pill (Owner 2026-12-31).
  it.each([
    activityCopy.pane.failed,
    safety.recordsCopy.nothingOpen,
    support.inquiryFormCopy.bodyPlaceholder,
    support.inquiryDetailCopy.replyPlaceholder,
    support.faqCopy.searchPlaceholder,
    ...Object.values(connectionCopy),
  ])('the line "%s" ends without a full stop', (line) => {
    expect(line).not.toMatch(/\.$/);
  });
});
