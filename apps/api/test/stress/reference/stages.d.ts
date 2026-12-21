export interface Stage {
  readonly script: 'accounts' | 'addresses' | 'capacity' | 'journey' | 'public-read';
  readonly profile?: string;
  readonly users: number;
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
export function usesAccounts(stage: Pick<Stage, 'script' | 'profile'>): boolean;
export const ADDRESS_LIMITS: Readonly<
  Record<'codeCheck' | 'api' | 'loginShort' | 'loginLong', { limit: number; seconds: number }>
>;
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
  stage: Pick<Stage, 'users'>,
): Readonly<Record<'codeCheck' | 'loginShort' | 'loginLong', number>>;
