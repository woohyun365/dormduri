import { z } from 'zod';
import { cursorComplete, cursorMessage, pageCursorSchema, pageQueryShape } from './paging.js';

/**
 * Auth events and the sign-up funnel for operators. No response carries a member id, an email or an address: an event
 * shows only the first characters of its email hash. Unknown fields are refused, so one the API adds by mistake fails.
 */

const isoDateTimeSchema = z.iso.datetime({ offset: true });
const countSchema = z.number().int().min(0);

/** Security events are kept for 90 days (docs/policies/data-retention.md), so no period is longer. */
export const AUTH_EVENT_MAX_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The first and last day of a period in Korea time, both counted. */
const periodShape = { from: z.iso.date(), to: z.iso.date() };
function checkPeriod(period: { from: string; to: string }, context: z.RefinementCtx): void {
  const days = (Date.parse(period.to) - Date.parse(period.from)) / DAY_MS + 1;
  if (days < 1 || days > AUTH_EVENT_MAX_DAYS) {
    context.addIssue({
      code: 'custom',
      path: ['to'],
      message: `a period has 1 to ${String(AUTH_EVENT_MAX_DAYS)} days`,
    });
  }
}

/** The events the daily chart counts. */
export const authEventChartTypeSchema = z.enum([
  'LOGIN_FAILURE',
  'LOGIN_LOCKOUT',
  'VERIFICATION_CODE_REQUESTED',
  'MAIL_SEND_FAILURE',
]);
/** Whose event it is: a member, a monitoring account, or no account (an unknown email). */
export const authEventAccountSchema = z.enum(['MEMBER', 'SYNTHETIC', 'NONE']);

export const authEventDailyQuerySchema = z.strictObject(periodShape).superRefine(checkPeriod);
export const authEventDailyResponseSchema = z
  .strictObject({
    ...periodShape,
    /** One row per day, type and account with events; a missing row is zero. */
    counts: z.array(
      z.strictObject({
        date: z.iso.date(),
        type: authEventChartTypeSchema,
        account: authEventAccountSchema,
        count: z.number().int().min(1),
      }),
    ),
  })
  .superRefine((response, context) => {
    const seen = new Set<string>();
    response.counts.forEach((row, index) => {
      const key = `${row.date} ${row.type} ${row.account}`;
      if (seen.has(key) || row.date < response.from || row.date > response.to) {
        context.addIssue({
          code: 'custom',
          path: ['counts', index],
          message: 'a day of the period has one row per type and account',
        });
      }
      seen.add(key);
    });
  });

// Event types stay codes in the list, so a type the API adds later does not break it.
const eventTypeSchema = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/u);

export const authEventListQuerySchema = z
  .strictObject({ ...periodShape, type: eventTypeSchema.optional(), ...pageQueryShape })
  .superRefine(checkPeriod)
  .refine(cursorComplete, cursorMessage);
export const authEventListResponseSchema = z.strictObject({
  events: z
    .array(
      z.strictObject({
        id: z.uuid(),
        type: eventTypeSchema,
        severity: z.enum(['INFO', 'WARNING', 'CRITICAL']),
        occurredAt: isoDateTimeSchema,
        account: authEventAccountSchema,
        emailHashPrefix: z
          .string()
          .regex(/^[a-f0-9]{8}$/u)
          .nullable(),
      }),
    )
    .max(100),
  nextPage: pageCursorSchema.nullable(),
});

const funnelDaysSchema = z.union([z.literal(7), z.literal(30)]);
export const signupFunnelQuerySchema = z.strictObject({
  days: z.enum(['7', '30']).default('7').transform(Number).pipe(funnelDaysSchema),
});
/** Of the members who joined in the period (no monitoring accounts), how many went on to each step. */
export const signupFunnelResponseSchema = z
  .strictObject({
    days: funnelDaysSchema,
    measuredAt: isoDateTimeSchema,
    signedUpCount: countSchema,
    emailVerifiedCount: countSchema,
    /** Members who logged in themselves; the session a sign-up opens is not a login. */
    firstLoginCount: countSchema,
  })
  .refine(
    (funnel) =>
      funnel.emailVerifiedCount <= funnel.signedUpCount &&
      funnel.firstLoginCount <= funnel.signedUpCount,
    { path: ['signedUpCount'], message: 'no step has more members than signed up' },
  );

export type AuthEventChartType = z.infer<typeof authEventChartTypeSchema>;
export type AuthEventAccount = z.infer<typeof authEventAccountSchema>;
export type AuthEventDailyQuery = z.infer<typeof authEventDailyQuerySchema>;
export type AuthEventDailyResponse = z.infer<typeof authEventDailyResponseSchema>;
export type AuthEventListQuery = z.infer<typeof authEventListQuerySchema>;
export type AuthEventListResponse = z.infer<typeof authEventListResponseSchema>;
export type SignupFunnelQuery = z.infer<typeof signupFunnelQuerySchema>;
export type SignupFunnelResponse = z.infer<typeof signupFunnelResponseSchema>;
