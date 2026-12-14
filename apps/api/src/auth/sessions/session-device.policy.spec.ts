import { describe, expect, it } from 'vitest';
import {
  resolveSessionClientKind,
  resolveSessionDevice,
  resolveSessionDeviceName,
} from './session-device.policy.js';

const AGENTS = {
  chromeMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  safariIpad:
    'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  chromeIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  edgeWindows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  samsungAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
  whaleWindows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Whale/4.29.282.14 Safari/537.36',
  kakaoAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-S921N Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.39 Mobile Safari/537.36;KAKAOTALK 2410960',
  operaChromeOs:
    'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/116.0.0.0',
} as const;

describe('session device name table', () => {
  it.each([
    [AGENTS.chromeMac, 'Chrome · macOS'],
    [AGENTS.safariIphone, 'Safari · iOS'],
    [AGENTS.safariIpad, 'Safari · iPadOS'],
    [AGENTS.chromeIphone, 'Chrome · iOS'],
    [AGENTS.edgeWindows, 'Edge · Windows'],
    [AGENTS.firefoxLinux, 'Firefox · Linux'],
    [AGENTS.samsungAndroid, 'Samsung Internet · Android'],
    [AGENTS.whaleWindows, 'Whale · Windows'],
    [AGENTS.kakaoAndroid, 'KakaoTalk · Android'],
    [AGENTS.operaChromeOs, 'Opera · ChromeOS'],
  ])('names %s as %s', (userAgent, name) => {
    expect(resolveSessionDeviceName(userAgent)).toBe(name);
  });

  it('keeps the side it knows and names the rest an unknown device', () => {
    expect(resolveSessionDeviceName('okhttp/4.12.0 (Android 14)')).toBe('Android');
    expect(resolveSessionDeviceName('Firefox/133.0')).toBe('Firefox');
    expect(resolveSessionDeviceName('curl/8.7.1')).toBe('알 수 없는 기기');
    expect(resolveSessionDeviceName('')).toBe('알 수 없는 기기');
    expect(resolveSessionDeviceName(null)).toBe('알 수 없는 기기');
  });

  it('reads only the start of a very long user agent', () => {
    expect(resolveSessionDeviceName(`${'x'.repeat(600)} Chrome/131.0 (Windows NT 10.0)`)).toBe(
      '알 수 없는 기기',
    );
    expect(resolveSessionDeviceName(`${AGENTS.chromeMac}${'x'.repeat(10_000)}`)).toBe(
      'Chrome · macOS',
    );
  });
});

describe('session client kind', () => {
  it('takes a known kind in any case and treats a missing or unknown value as WEB', () => {
    expect(resolveSessionClientKind('MOBILE')).toBe('MOBILE');
    expect(resolveSessionClientKind(' mobile ')).toBe('MOBILE');
    expect(resolveSessionClientKind('WEB')).toBe('WEB');
    expect(resolveSessionClientKind('DESKTOP')).toBe('WEB');
    expect(resolveSessionClientKind('')).toBe('WEB');
    expect(resolveSessionClientKind(undefined)).toBe('WEB');
  });

  it('builds the device from the request without keeping the raw user agent or IP', () => {
    const device = resolveSessionDevice({
      requestIp: '203.0.113.7',
      userAgent: AGENTS.chromeMac,
      clientKind: 'MOBILE',
    });

    expect(device).toEqual({ clientKind: 'MOBILE', deviceName: 'Chrome · macOS' });
  });
});
