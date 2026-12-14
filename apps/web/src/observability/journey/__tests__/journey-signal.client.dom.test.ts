import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  JOURNEY_SIGNAL_PATH,
  sendJourneySignal,
  watchJourneyScreen,
} from '../journey-signal.client';

const fetchMock = vi.fn<typeof fetch>();
const beacon = vi.fn<(url: string, body: string) => boolean>();

function beaconBodies(): unknown[] {
  return beacon.mock.calls.map(([, body]) => JSON.parse(body) as unknown);
}

function pageTransition(type: 'pagehide' | 'pageshow', persisted: boolean) {
  const event = new Event(type) as PageTransitionEvent;
  Object.defineProperty(event, 'persisted', { value: persisted });
  window.dispatchEvent(event);
}

describe('여정 신호 client', () => {
  beforeEach(() => {
    fetchMock.mockResolvedValue(new Response('{}'));
    beacon.mockReturnValue(true);
    vi.stubGlobal('fetch', fetchMock);
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: beacon });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'sendBeacon');
    vi.resetAllMocks();
  });

  it('단계 이름만 body로 beacon에 실어 BFF route로 보낸다', () => {
    sendJourneySignal('login_entered');

    expect(beacon).toHaveBeenCalledWith(JOURNEY_SIGNAL_PATH, '{"step":"login_entered"}');
    expect(JOURNEY_SIGNAL_PATH).toBe('/api/auth/journey');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('beacon이 없거나 받지 않으면 cookie 없이 page 뒤에도 사는 요청으로 보낸다', () => {
    beacon.mockReturnValue(false);
    sendJourneySignal('signup_legal_consent_left');
    Reflect.deleteProperty(navigator, 'sendBeacon');
    sendJourneySignal('password_change_entered');

    expect(fetchMock.mock.calls).toEqual(
      ['signup_legal_consent_left', 'password_change_entered'].map((step) => [
        JOURNEY_SIGNAL_PATH,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ step }),
          credentials: 'omit',
          keepalive: true,
        },
      ]),
    );
  });

  it('보내기가 실패해도 호출자에게 아무것도 돌려주지 않는다', async () => {
    beacon.mockImplementation(() => {
      throw new TypeError('beacon refused');
    });
    expect(() => sendJourneySignal('login_left')).not.toThrow();

    Reflect.deleteProperty(navigator, 'sendBeacon');
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(() => sendJourneySignal('login_left')).not.toThrow();
    await Promise.resolve();
    fetchMock.mockImplementation(() => {
      throw new TypeError('fetch refused');
    });
    expect(() => sendJourneySignal('login_left')).not.toThrow();
  });

  describe('화면 지켜보기', () => {
    it('진입을 바로 보내고 page를 떠날 때 떠남을 한 번만 보낸다', () => {
      const stop = watchJourneyScreen({
        entered: () => 'login_entered',
        left: () => 'login_left',
      });
      pageTransition('pagehide', false);
      pageTransition('pagehide', false);
      stop();

      expect(beaconBodies()).toEqual([{ step: 'login_entered' }, { step: 'login_left' }]);
    });

    it('화면이 닫히면(지켜보기를 멈추면) 떠남을 보내고 그 뒤 page 이벤트를 듣지 않는다', () => {
      const stop = watchJourneyScreen({
        entered: () => 'password_change_entered',
        left: () => 'password_change_left',
      });
      stop();
      pageTransition('pagehide', false);
      pageTransition('pageshow', true);

      expect(beaconBodies()).toEqual([
        { step: 'password_change_entered' },
        { step: 'password_change_left' },
      ]);
    });

    it('보낼 단계가 null이면 아무것도 보내지 않는다', () => {
      const stop = watchJourneyScreen({ entered: () => null, left: () => null });
      pageTransition('pagehide', false);
      stop();

      expect(beacon).not.toHaveBeenCalled();
    });

    it('뒤로 가기 cache에서 돌아온 page는 다시 진입을 보내고 다시 떠남을 보낸다', () => {
      const stop = watchJourneyScreen({
        entered: () => 'signup_email_verification_entered',
        left: () => 'signup_email_verification_left',
      });
      pageTransition('pageshow', true);
      pageTransition('pagehide', true);
      pageTransition('pageshow', false);
      pageTransition('pageshow', true);
      stop();

      expect(beaconBodies()).toEqual([
        { step: 'signup_email_verification_entered' },
        { step: 'signup_email_verification_left' },
        { step: 'signup_email_verification_entered' },
        { step: 'signup_email_verification_left' },
      ]);
    });
  });
});
