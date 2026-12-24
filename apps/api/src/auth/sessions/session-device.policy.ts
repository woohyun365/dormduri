import {
  AUTH_UNKNOWN_DEVICE_NAME,
  authClientKindSchema,
  type AuthClientKind,
} from '@repo/account-contract';
import type { AuthRequestContext } from '../../platform/security/access/auth-request-context.js';

/** What a session keeps about the device that signed in (AU-R155): no raw user agent and no IP. */
export interface AuthSessionDevice {
  readonly clientKind: AuthClientKind;
  readonly deviceName: string;
}

// User agents are matched only in their first characters; real ones are well under this length.
const USER_AGENT_SCAN_LIMIT = 512;

// First match wins. Browsers built on Chrome or Safari name those engines too, so they come first, and in-app
// browsers come before the engine they embed.
const BROWSERS: ReadonlyArray<readonly [name: string, pattern: RegExp]> = [
  ['KakaoTalk', /KAKAOTALK/i],
  ['Samsung Internet', /SamsungBrowser\//],
  ['Whale', /Whale\//],
  ['Edge', /\bEdg(?:e|A|iOS)?\//],
  ['Opera', /\bOPR\/|\bOPT\/|\bOpera\b/],
  ['Firefox', /\b(?:Firefox|FxiOS)\//],
  ['Chrome', /\b(?:Chrome|CriOS)\//],
  ['Safari', /\bSafari\//],
];

// iPhone and iPad user agents say "like Mac OS X" and Android ones say "Linux", so those come first.
const OPERATING_SYSTEMS: ReadonlyArray<readonly [name: string, pattern: RegExp]> = [
  ['iPadOS', /\biPad\b/],
  ['iOS', /\b(?:iPhone|iPod)\b/],
  ['Android', /\bAndroid\b/],
  ['ChromeOS', /\bCrOS\b/],
  ['Windows', /\bWindows\b/],
  ['macOS', /\bMacintosh\b|\bMac OS X\b/],
  ['Linux', /\bLinux\b/],
];

function firstMatch(
  table: ReadonlyArray<readonly [name: string, pattern: RegExp]>,
  userAgent: string,
): string | null {
  return table.find(([, pattern]) => pattern.test(userAgent))?.[0] ?? null;
}

/** '브라우저 · OS' from the fixed tables; one of the two when only one matches; otherwise the unknown name. */
export function resolveSessionDeviceName(userAgent: string | null | undefined): string {
  const scanned = (userAgent ?? '').slice(0, USER_AGENT_SCAN_LIMIT);
  const names = [firstMatch(BROWSERS, scanned), firstMatch(OPERATING_SYSTEMS, scanned)].filter(
    (name): name is string => name !== null,
  );
  return names.length > 0 ? names.join(' · ') : AUTH_UNKNOWN_DEVICE_NAME;
}

/** The client kind header value, or `WEB` when it is missing or not a known kind. */
export function resolveSessionClientKind(header: string | null | undefined): AuthClientKind {
  const parsed = authClientKindSchema.safeParse(header?.trim().toUpperCase());
  return parsed.success ? parsed.data : 'WEB';
}

export function resolveSessionDevice(requestContext: AuthRequestContext): AuthSessionDevice {
  return {
    clientKind: resolveSessionClientKind(requestContext.clientKind),
    deviceName: resolveSessionDeviceName(requestContext.userAgent),
  };
}
