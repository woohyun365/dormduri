import { resolveRetryAfterSeconds } from './error-mapper';

/** What the service or the BFF answered when it refused a request: the screen's model decides from these. */
export type AccountRefusal = {
  readonly status: number;
  readonly code?: string;
  readonly fieldErrors?: Readonly<Record<string, string>>;
  readonly retryAfterSeconds?: number;
  /**
   * The wait the server before the BFF asked for while it is closed. It is meant for crawlers too, so no form counts it down;
   * only what is asked again behind the page keeps to it (@/connection/readUntilReached.ts).
   */
  readonly closedSeconds?: number;
  /** When the service takes the request again, for a limit that names the time (a member's inquiries). */
  readonly retryAt?: string;
};

/** A signed-in request's answer. A request that did not reach the BFF throws, as the other auth calls do. */
export type AccountResult<T> =
  { readonly ok: true; readonly data: T } | ({ readonly ok: false } & AccountRefusal);

type RefusalBody = {
  code?: unknown;
  fieldErrors?: unknown;
  retryAfterSeconds?: number;
  retryAt?: unknown;
};

export function refusalOf(
  status: number,
  body: RefusalBody,
  headerSeconds: number | undefined,
): { readonly ok: false } & AccountRefusal {
  const retryAfterSeconds = resolveRetryAfterSeconds(status, body, headerSeconds);
  const fieldErrors = stringRecord(body.fieldErrors);
  const closed = status === 503 && typeof body.code !== 'string' && retryAfterSeconds === undefined;
  return {
    ok: false,
    status,
    ...(typeof body.code === 'string' ? { code: body.code } : {}),
    ...(fieldErrors ? { fieldErrors } : {}),
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    ...(closed && headerSeconds !== undefined ? { closedSeconds: headerSeconds } : {}),
    ...(typeof body.retryAt === 'string' ? { retryAt: body.retryAt } : {}),
  };
}

/** A success status whose body is not the contract: the screen says the service failed. */
export const invalidAnswer = { ok: false, status: 502, code: 'BFF_RESPONSE_INVALID' } as const;

/**
 * A success status whose body is not the contract, for a request the service carried out all the same (leaving the
 * service). Its own code keeps it apart from a refusal whose body was not JSON, which `requestJson` marks
 * `BFF_RESPONSE_INVALID` with the refusal's status.
 */
export const acceptedUnreadableAnswer = {
  ok: false,
  status: 502,
  code: 'BFF_ACCEPTED_ANSWER_INVALID',
} as const;

function stringRecord(value: unknown): Record<string, string> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const entries = Object.entries(value).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}
