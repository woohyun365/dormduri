import type { PrismaService } from '#platform/database/prisma.service.js';
import { formatKstDate, toKstStartMs } from '#platform/time/kst-date.js';
import type { PolicyTableRows } from '../domain/policy-table-rows.policy.js';
import { findPrivacyPolicyRowsSince } from './privacy-policy-retention-rows.query.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MOST_MS = 60_000;

/**
 * How long an answer read at `now` holds. A version comes into effect at midnight in Korea, so an answer never outlives
 * the day it was read on.
 */
export function policyRowsAnswerHoldsMs(now: Date): number {
  return Math.min(MOST_MS, toKstStartMs(formatKstDate(now)) + DAY_MS - now.getTime());
}

/**
 * Since when the privacy policy in effect has disclosed these rows, for a module that may only collect what the policy
 * discloses: nobody turns the collection on by hand, and a later version without the rows stops it. An answer is kept for
 * a minute; a failed read is not kept, and whoever asked collects nothing.
 */
export class PrivacyPolicyRowsReader {
  private answer: { readonly since: string | null; readonly holdsUntilMs: number } | null = null;
  private reading: Promise<string | null> | null = null;

  constructor(
    private readonly prisma: Pick<PrismaService, 'getDatabaseNow' | 'legalDocumentVersion'>,
    private readonly table: PolicyTableRows,
  ) {}

  /** The first Korean day of the unbroken run of versions with these rows, or null while the version in effect lacks one. */
  protected disclosedSince(): Promise<string | null> {
    if (this.answer && Date.now() < this.answer.holdsUntilMs) {
      return Promise.resolve(this.answer.since);
    }
    this.reading ??= this.read().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  private async read(): Promise<string | null> {
    const askedAtMs = Date.now();
    const now = await this.prisma.getDatabaseNow();
    const since = await findPrivacyPolicyRowsSince(this.prisma, this.table, now);
    this.answer = { since, holdsUntilMs: askedAtMs + policyRowsAnswerHoldsMs(now) };
    return since;
  }
}
