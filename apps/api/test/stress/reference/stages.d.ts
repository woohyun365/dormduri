/** 운영의 무중단 전환을 하는 시각(부하를 시작한 때부터의 초). */
export interface Rollout {
  /** 새 API를 준비하기 시작하는 때. 없으면 부하를 보내기 전에 준비를 끝낸다. */
  readonly prepareAfterSeconds?: number;
  /** 보낼 곳을 바꾸는 때. 없으면 준비가 끝나는 대로 바꾼다. */
  readonly switchAtSeconds?: number;
  /** 이때까지 보낼 곳을 바꾸지 못하면 그 단계는 재지 못한 것이다. */
  readonly switchBySeconds?: number;
  /** 바꾼 뒤 옛 API를 멈출 때까지 둘을 함께 두는 시간. */
  readonly keepSeconds: number;
}

export interface MemberPace {
  readonly loginsPerSecond: number;
  readonly screens: number;
  readonly unreadPerScreen: 0 | 1;
  readonly roundSeconds: number;
  readonly notificationSeconds: number;
}

export interface Stage {
  readonly script: 'accounts' | 'addresses' | 'capacity' | 'journey' | 'members' | 'public-read';
  readonly profile?: string;
  readonly users: number;
  /** 로그인해 알림 연결을 쥐고 화면을 읽는 회원 수. 없으면 인증만의 단계다. */
  readonly members?: number;
  readonly minutes: number;
  readonly warmupMinutes: number;
  readonly alignMinutes?: number;
  readonly judged?: readonly string[];
  readonly addressIndex?: number;
  readonly journeyUsers?: number;
  readonly mailDelayMilliseconds?: number;
  readonly apiSetting?: 'threadpool-8';
  readonly requestsPerSecond?: number;
  readonly exhaustsLoginLimit?: true;
  /** accounts 단계 한 번이 만든 계정으로 돌릴 수 있는 회수. */
  readonly runsPerAccounts?: number;
  readonly before?: 'restart-api';
  readonly during?: { readonly afterSeconds: number; readonly command: 'restart-api' };
  readonly after?: 'restart-api';
  readonly rollout?: Rollout;
  /** 배선 확인(run-stage.mjs --rehearsal)만 준다. */
  readonly scale?: number;
  readonly accounts?: number;
}

export const LOAD_ADDRESS_COUNT: number;
export const JOURNEY_SECONDS: number;
export const CODE_CHECK_GAP_SECONDS: number;
export const ACCOUNT_POOL_SIZE: number;
export const FAILURE_FROM: number;
export const ATTACK_ACCOUNTS: number;
export const DISTRIBUTED_FAILURES: Readonly<Record<'perSecond' | 'seconds', number>>;
export function distributedFailureAccount(iteration: number): number;
export function burstAccount(attempt: number, place: number): number;
export const ACCOUNT_GAP_SECONDS: number;
export function resendWhenBusy<Answer extends { readonly status?: number }>(
  send: () => Answer,
  wait: () => void,
): Answer;
/** random은 0 이상 1 미만이다. */
export function waitBeforeUsingCode(operation: string, random: number): number;
export const ATTACK_ADDRESSES: number;
export const NORMAL_LOGIN_SECONDS: number;
export function waitBeforeFirstLogin(slot: number): number;
export const MEMBER_PACES: Readonly<Record<'mixed' | 'reconnect', MemberPace>>;
export function paceOf(stage: Pick<Stage, 'profile'>): MemberPace;
export function secondsToJoin(members: number, pace: Pick<MemberPace, 'loginsPerSecond'>): number;
export function joinSeconds(stage: Pick<Stage, 'members' | 'profile'>): number;
export function memberAccount(index: number): number;
export function usesAccounts(stage: Pick<Stage, 'script' | 'profile' | 'members'>): boolean;
export const ADDRESS_LIMITS: Readonly<
  Record<
    'codeCheck' | 'ticket' | 'connection' | 'notices' | 'session' | 'loginShort' | 'loginLong',
    { limit: number; seconds: number }
  >
>;
export const ACCOUNT_LIMITS: Readonly<Record<'api', { limit: number; seconds: number }>>;
export function worstAccountReads(
  pace: Pick<MemberPace, 'screens' | 'roundSeconds' | 'notificationSeconds'>,
): number;
export const STAGES: Readonly<Record<string, Stage>>;
export const PUBLIC_READ_STEPS: readonly number[];
export const RUN_ORDER: readonly string[];
export function burstNeeded(stage: Pick<Stage, 'minutes'>): number;
export function loginFailurePlan(
  virtualUser: number,
  iteration: number,
): { readonly wrongFirst: boolean; readonly lockLast: boolean };
export function wrongPasswordTurn(iteration: number): number | null;
export function loginsPerAddress(stage: Stage): number;
export function worstAddressRequests(
  stage: Pick<Stage, 'users' | 'members'>,
): Readonly<
  Record<
    'codeCheck' | 'ticket' | 'connection' | 'notices' | 'session' | 'loginShort' | 'loginLong',
    number
  >
>;
export const JOURNEY_SIGNALS: readonly string[];
export function worstEntrySignals(
  stage: Pick<Stage, 'script' | 'profile' | 'users' | 'journeyUsers'>,
): number;
