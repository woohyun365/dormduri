import {
  AUTH_SESSION_IS_CURRENT_CODE,
  AUTH_SESSION_NOT_FOUND_CODE,
  type AuthSessionDevice,
} from '@repo/account-contract';
import {
  isReconsentRefusal,
  isRestrictedRefusal,
  isSignedOutRefusal,
  type AccountRefusal,
} from './accountRefusal';

/** The device list, as the controller read it. */
export type DeviceList =
  | { readonly status: 'loading' }
  | { readonly status: 'unavailable' }
  | { readonly status: 'ready'; readonly devices: readonly AuthSessionDevice[] };

/** This device first, then the others by their latest use. */
export function orderDevices(devices: readonly AuthSessionDevice[]): AuthSessionDevice[] {
  return [...devices].sort((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1;
    return b.lastUsedAt.localeCompare(a.lastUsedAt);
  });
}

/** What a device is drawn as. */
export type DeviceShape = 'phone' | 'tablet' | 'computer';

/**
 * The shape by the operating system at the end of the device's name ('브라우저 · OS', from the service's fixed table). An
 * Android tablet says Android as a phone does, so it is drawn as a phone. Our own app on a system the name does not tell is a
 * phone; any other unknown device is drawn as a computer.
 */
export function shapeOfDevice({
  deviceName,
  clientKind,
}: Pick<AuthSessionDevice, 'deviceName' | 'clientKind'>): DeviceShape {
  const system = deviceName.split(' · ').at(-1);
  if (system === 'iPadOS') return 'tablet';
  return system === 'iOS' || system === 'Android' || clientKind === 'MOBILE' ? 'phone' : 'computer';
}

const seoulDay = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'long',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const seoulDayWithYear = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const seoulYear = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric' });

/** The latest use in Korean time ('12월 9일 오후 3:02'), with the year when it is not this year's. */
export function formatLastUsed(iso: string, now: Date): string {
  const at = new Date(iso);
  return seoulYear.format(at) === seoulYear.format(now)
    ? seoulDay.format(at)
    : seoulDayWithYear.format(at);
}

/**
 * Where ending another device's login leaves the member: the device gone from the list, because it was ended already
 * or never was another device's login (`gone`), at the login screen, the reconsent screen or the restriction's page, or
 * on the list for another try.
 */
export type DeviceLogoutFailure =
  | { readonly kind: 'gone' }
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'reconsent' }
  | { readonly kind: 'restricted' }
  | { readonly kind: 'server' }
  | { readonly kind: 'network' };

export function mapDeviceLogoutRefusal(refusal: AccountRefusal): DeviceLogoutFailure {
  if (isRestrictedRefusal(refusal)) return { kind: 'restricted' };
  if (isReconsentRefusal(refusal)) return { kind: 'reconsent' };
  if (isSignedOutRefusal(refusal)) return { kind: 'signed-out' };
  if (
    refusal.code === AUTH_SESSION_NOT_FOUND_CODE ||
    refusal.code === AUTH_SESSION_IS_CURRENT_CODE
  ) {
    return { kind: 'gone' };
  }
  return { kind: 'server' };
}

/** This member's devices other than the one in use: what '다른 기기 모두 로그아웃' would end. */
export function countOtherDevices(devices: readonly AuthSessionDevice[]): number {
  return devices.filter((device) => !device.current).length;
}

/**
 * Where ending every other device leaves the member when it was refused: at the login screen, the reconsent screen or the
 * restriction's page, or on the list for another try. No device of the list can be gone for it, as it names none.
 */
export type OthersLogoutFailure = Exclude<DeviceLogoutFailure, { readonly kind: 'gone' }>;

export function mapOthersLogoutRefusal(refusal: AccountRefusal): OthersLogoutFailure {
  if (isRestrictedRefusal(refusal)) return { kind: 'restricted' };
  if (isReconsentRefusal(refusal)) return { kind: 'reconsent' };
  if (isSignedOutRefusal(refusal)) return { kind: 'signed-out' };
  return { kind: 'server' };
}
