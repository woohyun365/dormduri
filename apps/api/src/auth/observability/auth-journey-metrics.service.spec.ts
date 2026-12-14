import { describe, expect, it, vi } from 'vitest';
import { AUTH_JOURNEY_SIGNAL_STEPS } from '@repo/account-contract';
import type { DomainMetricsPort } from '../../platform/observability/metrics/domain-metrics.port.js';
import { assertDomainMetricLabelNames } from '../../platform/observability/metrics/metric-label.policy.js';
import { AUTH_METRIC_DEFINITIONS } from './auth-metric.definitions.js';
import { AUTH_JOURNEY_SERIES, AuthJourneyMetricsService } from './auth-journey-metrics.service.js';

const JOURNEY_METRIC = 'api_auth_journey_steps_total';

const API_SERIES = [
  { flow: 'signup', step: 'code_send', outcome: 'success' },
  { flow: 'signup', step: 'code_verify', outcome: 'success' },
  { flow: 'signup', step: 'complete', outcome: 'success' },
  { flow: 'login', step: 'submit', outcome: 'success' },
  { flow: 'login', step: 'submit', outcome: 'failure' },
  { flow: 'password_change', step: 'code_send', outcome: 'success' },
  { flow: 'password_change', step: 'code_verify', outcome: 'success' },
  { flow: 'password_change', step: 'complete', outcome: 'success' },
];

const BROWSER_SERIES = [
  { flow: 'login', step: 'screen', outcome: 'entered' },
  { flow: 'login', step: 'screen', outcome: 'left' },
  { flow: 'password_change', step: 'screen', outcome: 'entered' },
  { flow: 'password_change', step: 'screen', outcome: 'left' },
  ...['email_verification', 'legal_consent', 'account_credentials', 'academic_identity'].flatMap(
    (step) => [
      { flow: 'signup', step, outcome: 'entered' },
      { flow: 'signup', step, outcome: 'left' },
    ],
  ),
];

function makeMetrics() {
  return {
    incrementCounter: vi.fn(),
    setGauge: vi.fn(),
    observeHistogram: vi.fn(),
  } satisfies DomainMetricsPort;
}

function journeyCall(labels: { flow: string; step: string; outcome: string }) {
  return { name: JOURNEY_METRIC, labels };
}

describe('AuthJourneyMetricsService', () => {
  it('여정 counter는 Auth 운영 지표와 다른 이름이고 label은 flow·step·outcome만이다', () => {
    const definition = AUTH_METRIC_DEFINITIONS.find(
      (candidate) => candidate.name === JOURNEY_METRIC,
    );

    expect(definition).toMatchObject({ kind: 'counter', labelNames: ['flow', 'step', 'outcome'] });
    expect(() => assertDomainMetricLabelNames(['flow', 'step', 'outcome'])).not.toThrow();
  });

  it('label 값은 API 단계와 browser 단계의 닫힌 목록이다', () => {
    expect(AUTH_JOURNEY_SERIES).toEqual([...API_SERIES, ...BROWSER_SERIES]);
  });

  it('새 process는 시작 때 모든 단계 칸을 0으로 등록해 기록 전에도 dashboard에 0이 보인다', () => {
    const metrics = makeMetrics();
    const service = new AuthJourneyMetricsService(metrics);

    service.onApplicationBootstrap();

    expect(metrics.incrementCounter.mock.calls).toEqual(
      [...API_SERIES, ...BROWSER_SERIES].map((labels) => [{ ...journeyCall(labels), value: 0 }]),
    );
  });

  it('가입 code 발송·code 확인·완료를 센다', () => {
    const metrics = makeMetrics();
    const service = new AuthJourneyMetricsService(metrics);

    service.recordSignupStep('code_send');
    service.recordSignupStep('code_verify');
    service.recordSignupStep('complete');

    expect(metrics.incrementCounter.mock.calls).toEqual([
      [journeyCall({ flow: 'signup', step: 'code_send', outcome: 'success' })],
      [journeyCall({ flow: 'signup', step: 'code_verify', outcome: 'success' })],
      [journeyCall({ flow: 'signup', step: 'complete', outcome: 'success' })],
    ]);
  });

  it('로그인 결과는 계정을 모르면 세고, 계정을 알면 MEMBER만 센다', () => {
    const metrics = makeMetrics();
    const service = new AuthJourneyMetricsService(metrics);

    service.recordLoginResult('failure', null);
    service.recordLoginResult('failure', 'MEMBER');
    service.recordLoginResult('success', 'MEMBER');
    service.recordLoginResult('success', 'SYNTHETIC_UNATTENDED');
    service.recordLoginResult('failure', 'SYNTHETIC_OWNER_CHECK');

    expect(metrics.incrementCounter.mock.calls).toEqual([
      [journeyCall({ flow: 'login', step: 'submit', outcome: 'failure' })],
      [journeyCall({ flow: 'login', step: 'submit', outcome: 'failure' })],
      [journeyCall({ flow: 'login', step: 'submit', outcome: 'success' })],
    ]);
  });

  it('비밀번호 변경 단계는 계정 종류가 MEMBER일 때만 세고 종류를 모르면 세지 않는다', () => {
    const metrics = makeMetrics();
    const service = new AuthJourneyMetricsService(metrics);

    service.recordPasswordChangeStep('complete', 'MEMBER');
    service.recordPasswordChangeStep('code_send', 'MEMBER');
    service.recordPasswordChangeStep('code_verify', 'MEMBER');
    service.recordPasswordChangeStep('complete', undefined);
    service.recordPasswordChangeStep('complete', 'SYNTHETIC_UNATTENDED');

    expect(metrics.incrementCounter.mock.calls).toEqual([
      [journeyCall({ flow: 'password_change', step: 'complete', outcome: 'success' })],
      [journeyCall({ flow: 'password_change', step: 'code_send', outcome: 'success' })],
      [journeyCall({ flow: 'password_change', step: 'code_verify', outcome: 'success' })],
    ]);
  });

  it('browser 신호 단계마다 정해진 칸 하나를 센다', () => {
    const metrics = makeMetrics();
    const service = new AuthJourneyMetricsService(metrics);

    for (const step of AUTH_JOURNEY_SIGNAL_STEPS) {
      service.recordBrowserSignal(step);
    }

    expect(metrics.incrementCounter.mock.calls).toEqual(
      BROWSER_SERIES.map((labels) => [journeyCall(labels)]),
    );
  });

  it('metric adapter 실패를 제품 요청으로 전파하지 않는다', () => {
    const metrics = makeMetrics();
    metrics.incrementCounter.mockImplementation(() => {
      throw new Error('registry rejected');
    });
    const service = new AuthJourneyMetricsService(metrics);

    expect(() => service.onApplicationBootstrap()).not.toThrow();
    expect(() => service.recordSignupStep('complete')).not.toThrow();
    expect(() => service.recordLoginResult('success', 'MEMBER')).not.toThrow();
    expect(() => service.recordPasswordChangeStep('complete', 'MEMBER')).not.toThrow();
    expect(() => service.recordBrowserSignal('login_entered')).not.toThrow();
  });

  it('metric port가 없으면 아무것도 하지 않는다', () => {
    const service = new AuthJourneyMetricsService();

    expect(() => service.onApplicationBootstrap()).not.toThrow();
    expect(() => service.recordBrowserSignal('signup_legal_consent_left')).not.toThrow();
  });
});
