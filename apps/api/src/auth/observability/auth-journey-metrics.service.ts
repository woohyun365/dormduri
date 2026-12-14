import { Inject, Injectable, Optional, type OnApplicationBootstrap } from '@nestjs/common';
import type { AuthJourneySignalStep } from '@repo/account-contract';
import type { UserAccountKind } from '@repo/database/enums';
import {
  DOMAIN_METRICS_PORT,
  recordDomainMetricSafely,
  type DomainMetricsPort,
} from '../../platform/observability/metrics/domain-metrics.port.js';

export type AuthJourneyFlow = 'signup' | 'login' | 'password_change';
export type AuthSignupJourneyStep = 'code_send' | 'code_verify' | 'complete';
/** The series list holds the password change code steps too, so they start at 0 whether or not a caller counts them. */
export type AuthPasswordChangeJourneyStep = 'code_send' | 'code_verify' | 'complete';
export type AuthLoginJourneyOutcome = 'success' | 'failure';

interface AuthJourneySeries {
  readonly flow: AuthJourneyFlow;
  readonly step: string;
  readonly outcome: string;
}

const BROWSER_SIGNAL_SERIES = {
  login_entered: { flow: 'login', step: 'screen', outcome: 'entered' },
  login_left: { flow: 'login', step: 'screen', outcome: 'left' },
  password_change_entered: { flow: 'password_change', step: 'screen', outcome: 'entered' },
  password_change_left: { flow: 'password_change', step: 'screen', outcome: 'left' },
  signup_email_verification_entered: {
    flow: 'signup',
    step: 'email_verification',
    outcome: 'entered',
  },
  signup_email_verification_left: { flow: 'signup', step: 'email_verification', outcome: 'left' },
  signup_legal_consent_entered: { flow: 'signup', step: 'legal_consent', outcome: 'entered' },
  signup_legal_consent_left: { flow: 'signup', step: 'legal_consent', outcome: 'left' },
  signup_account_credentials_entered: {
    flow: 'signup',
    step: 'account_credentials',
    outcome: 'entered',
  },
  signup_account_credentials_left: { flow: 'signup', step: 'account_credentials', outcome: 'left' },
  signup_academic_identity_entered: {
    flow: 'signup',
    step: 'academic_identity',
    outcome: 'entered',
  },
  signup_academic_identity_left: { flow: 'signup', step: 'academic_identity', outcome: 'left' },
} as const satisfies Record<AuthJourneySignalStep, AuthJourneySeries>;

/**
 * Every flow, step and outcome the counter can carry (D-PO7): the steps the API sees, then the browser-only steps.
 * Completion counts once whatever way it was reached.
 */
export const AUTH_JOURNEY_SERIES: readonly AuthJourneySeries[] = [
  { flow: 'signup', step: 'code_send', outcome: 'success' },
  { flow: 'signup', step: 'code_verify', outcome: 'success' },
  { flow: 'signup', step: 'complete', outcome: 'success' },
  { flow: 'login', step: 'submit', outcome: 'success' },
  { flow: 'login', step: 'submit', outcome: 'failure' },
  { flow: 'password_change', step: 'code_send', outcome: 'success' },
  { flow: 'password_change', step: 'code_verify', outcome: 'success' },
  { flow: 'password_change', step: 'complete', outcome: 'success' },
  ...Object.values(BROWSER_SIGNAL_SERIES),
];

/**
 * The product journey counter. A step taken by a known account counts only for a member, so synthetic accounts
 * stay out of the product numbers (VO-15); steps before the account is known cannot tell them apart. A failure to
 * record never reaches the product request.
 */
@Injectable()
export class AuthJourneyMetricsService implements OnApplicationBootstrap {
  constructor(
    @Optional()
    @Inject(DOMAIN_METRICS_PORT)
    private readonly domainMetrics?: DomainMetricsPort,
  ) {}

  // Labelled counters show no sample until a label set is used, so a new process adds every series at 0: the
  // dashboard shows 0 for a step nobody has taken yet, the password change code steps included.
  onApplicationBootstrap(): void {
    for (const series of AUTH_JOURNEY_SERIES) {
      this.record(series, 0);
    }
  }

  recordSignupStep(step: AuthSignupJourneyStep): void {
    this.record({ flow: 'signup', step, outcome: 'success' });
  }

  /** `accountKind` is null while the login has not found the account. */
  recordLoginResult(outcome: AuthLoginJourneyOutcome, accountKind: UserAccountKind | null): void {
    if (accountKind !== null && accountKind !== 'MEMBER') {
      return;
    }
    this.record({ flow: 'login', step: 'submit', outcome });
  }

  /** `accountKind` comes from the session; without it the step is not counted. */
  recordPasswordChangeStep(
    step: AuthPasswordChangeJourneyStep,
    accountKind: UserAccountKind | undefined,
  ): void {
    if (accountKind !== 'MEMBER') {
      return;
    }
    this.record({ flow: 'password_change', step, outcome: 'success' });
  }

  recordBrowserSignal(step: AuthJourneySignalStep): void {
    this.record(BROWSER_SIGNAL_SERIES[step]);
  }

  private record(series: AuthJourneySeries, value?: number): void {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({
        name: 'api_auth_journey_steps_total',
        labels: { flow: series.flow, step: series.step, outcome: series.outcome },
        ...(value === undefined ? {} : { value }),
      }),
    );
  }
}
