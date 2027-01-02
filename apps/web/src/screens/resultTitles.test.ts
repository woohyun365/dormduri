import { describe, expect, it } from 'vitest';
import * as deletion from './account/model/deleteCopy';
import * as devices from './account/model/devicesCopy';
import * as passwordChange from './account/model/passwordChangeCopy';
import * as codeStep from './auth/model/codeStepCopy';
import * as findEmail from './auth/model/findEmailCopy';
import * as login from './auth/model/loginCopy';
import * as passwordReset from './auth/model/passwordResetCopy';
import * as reconsent from './auth/model/reconsentCopy';
import * as signup from './auth/model/signupCopy';
import * as notices from './notices/model/noticeCopy';
import * as notifications from './notifications/model/notificationCopy';
import * as restricted from './safety/model/restrictedCopy';
import * as safety from './safety/model/safetyCopy';
import * as settings from './settings/model/settingsCopy';
import * as support from './support/model/supportCopy';
import { activityCopy } from './ui/model/activityCopy';
import { connectionCopy } from './ui/model/connectionCopy';
import * as emailCode from './ui/model/emailCodeCopy';
import * as restrictedPage from './ui/model/restrictedPageCopy';

// The title of a notice or a page is a heading, so it ends without a full stop, in every shape of notice (Owner
// 2026-12-31). It is a `title` in the copy, in one line, in several, or one for each outcome. Only the words of a read that
// runs (`loading`) are a sentence.
function noticeTitles(value: unknown, path: string): [string, string][] {
  if (typeof value !== 'object' || value === null || path.endsWith('.loading')) return [];
  return Object.entries(value).flatMap(([key, inner]): [string, string][] => {
    const at = `${path}.${key}`;
    if (key !== 'title') return noticeTitles(inner, at);
    const lines: unknown[] =
      typeof inner === 'object' && inner !== null ? Object.values(inner) : [inner];
    return lines.flatMap((line): [string, string][] =>
      typeof line === 'string' ? [[at, line]] : [],
    );
  });
}

const titles = Object.entries({
  deletion,
  devices,
  passwordChange,
  codeStep,
  findEmail,
  login,
  passwordReset,
  reconsent,
  signup,
  notices,
  notifications,
  restricted,
  safety,
  settings,
  support,
  emailCode,
  restrictedPage,
}).flatMap(([name, copy]) => noticeTitles({ ...copy }, name));

describe('notice titles', () => {
  it('finds the notices of every screen', () => {
    const screens = new Set(titles.map(([path]) => path.split('.')[0]));
    expect(screens.size).toBeGreaterThanOrEqual(15);
  });

  it.each(titles)('%s ends without a full stop', (_path, title) => {
    expect(title).not.toMatch(/\.$/);
  });

  // The titles the copy keeps as words of their own, whose lines come from somewhere else or not at all.
  it.each([
    devices.devicesCopy.noOthers,
    devices.devicesCopy.gone,
    passwordChange.passwordChangeCopy.reauthenticate,
    login.loginCopy.invalidCredentials,
    login.loginCopy.locked,
    login.loginCopy.throttled,
    login.loginCopy.capacity,
    login.loginCopy.restricted,
    login.loginCopy.failed,
    signup.signupCredentialsCopy.nicknameUnavailable,
  ])('the title "%s" ends without a full stop', (title) => {
    expect(title).not.toMatch(/\.$/);
  });

  // A short line that stands alone, the grey words of an empty field and the words of the connection pill (Owner 2026-12-31).
  it.each([
    activityCopy.pane.failed,
    ...Object.values(safety.recordsCopy.noneOfKind),
    support.inquiryFormCopy.bodyPlaceholder,
    support.inquiryDetailCopy.replyPlaceholder,
    support.faqCopy.searchPlaceholder,
    ...Object.values(connectionCopy),
  ])('the line "%s" ends without a full stop', (line) => {
    expect(line).not.toMatch(/\.$/);
  });
});
