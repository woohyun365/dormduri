import {
  findMemberIdByEmail,
  findMemberIdByNickname,
  hashAuthPersistenceDimension,
  readCodeMail,
  readMemberDetail,
  type CodeMail,
} from '@repo/account-data-access';
import type {
  BackofficeCodeMailLookupRequest,
  BackofficeCodeMailLookupResponse,
  BackofficeUserDetailResponse,
  BackofficeUserLookupRequest,
  BackofficeViewPurpose,
} from '@repo/shared/backoffice';
import type { TargetViewAudit } from '../audit/target-view-audit.js';
import type { BackofficeSettings } from '../platform/config/backoffice-settings.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '../platform/database/backoffice-prisma.js';
import { transactionNow } from '../platform/database/transaction-now.js';
import { BackofficeApiError } from '../platform/http/api-error.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import { toCodeMailResponse, toUserDetailResponse } from './user-detail-response.js';

/**
 * Members for operators (README §11). Each answer holds personal data, so the read and its audit row share one
 * transaction (operator-access.md OA-R12). The member is read before the row is written: the row holds the operator's
 * view lock until the commit.
 */
export class UsersService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly targetViews: TargetViewAudit,
    private readonly codeMail: BackofficeSettings['codeMail'],
  ) {}

  /** Finds one member by the whole email or nickname. A search that finds no one is recorded too. */
  async lookup(
    session: AdminRequestSession,
    request: BackofficeUserLookupRequest,
    requestId: string,
  ): Promise<BackofficeUserDetailResponse> {
    const actor = { ...session, requestId };
    const { purpose } = request;
    const found = await this.targetViews.open(
      this.prisma,
      async (tx, recordView, recordEmptyLookup) => {
        const userId =
          'email' in request
            ? await findMemberIdByEmail(tx, request.email)
            : await findMemberIdByNickname(tx, request.nickname);
        const member = userId === null ? null : await this.read(tx, userId);
        if (member === null) {
          await recordEmptyLookup({ actor, purpose });
          return null;
        }
        await recordView({
          actor,
          targetType: 'USER_ACCOUNT',
          targetId: member.user.id,
          purpose,
        });
        return member;
      },
    );
    // Thrown after the commit: an error inside the transaction would take the audit row back.
    if (found === null) throw new BackofficeApiError('not_found');
    return found;
  }

  /** One member by id. An id of no member opens nothing, so it leaves no row. */
  detail(
    session: AdminRequestSession,
    userId: string,
    purpose: BackofficeViewPurpose,
    requestId: string,
  ): Promise<BackofficeUserDetailResponse> {
    return this.targetViews.open(this.prisma, async (tx, recordView) => {
      const member = await this.read(tx, userId);
      if (member === null) throw new BackofficeApiError('not_found');
      await recordView({
        actor: { ...session, requestId },
        targetType: 'USER_ACCOUNT',
        targetId: userId,
        purpose,
      });
      return member;
    });
  }

  /**
   * The code requests of one address, also one of no member: someone who never got the sign-up code writes in too. The
   * row names no member even when the address has one, because the answer does not say so.
   */
  codeMailLookup(
    session: AdminRequestSession,
    { email, purpose }: BackofficeCodeMailLookupRequest,
    requestId: string,
  ): Promise<BackofficeCodeMailLookupResponse> {
    return this.targetViews.open(
      this.prisma,
      async (tx, _recordView, _recordEmptyLookup, recordCodeMailLookup) => {
        const found = await this.readCodeMail(tx, email, await transactionNow(tx));
        await recordCodeMailLookup({
          actor: { ...session, requestId },
          purpose,
          matches: found.requests.items.length,
        });
        return toCodeMailResponse(found);
      },
    );
  }

  private async read(
    tx: BackofficeTransaction,
    userId: string,
  ): Promise<BackofficeUserDetailResponse | null> {
    const now = await transactionNow(tx);
    const member = await readMemberDetail(tx, userId, now);
    if (member === null) return null;
    const { email } = member.user;
    // A withdrawn member has no email here, so its records stay closed.
    return toUserDetailResponse(
      member,
      email === null ? null : await this.readCodeMail(tx, email, now),
    );
  }

  private readCodeMail(tx: BackofficeTransaction, email: string, now: Date): Promise<CodeMail> {
    const { lookupKey, requestLimit } = this.codeMail;
    const subjectKey = hashAuthPersistenceDimension(
      'subject',
      email,
      lookupKey.secret,
      lookupKey.keyVersion,
    );
    return readCodeMail(tx, subjectKey, requestLimit, now);
  }
}
