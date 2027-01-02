import {
  endMemberSessions,
  findMemberIdByEmail,
  findMemberIdByNickname,
  grantAcademicChange,
  hashAuthPersistenceDimension,
  MemberAcademicGrantError,
  MemberSessionEndError,
  readCodeMail,
  readMemberDetail,
  type CodeMail,
  type SessionEndSignal,
} from '@repo/account-data-access';
import type {
  BackofficeAcademicGrantRequest,
  BackofficeAcademicGrantResponse,
  BackofficeCodeMailLookupRequest,
  BackofficeCodeMailLookupResponse,
  BackofficeUserDetailResponse,
  BackofficeUserLookupRequest,
  BackofficeUserSessionEndReason,
  BackofficeUserSessionEndResponse,
  BackofficeViewPurpose,
} from '@repo/shared/backoffice';
import { adminActor, type AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import type { TargetViewAudit } from '#operator/audit/target-view-audit.js';
import type { BackofficeSettings } from '#platform/config/backoffice-settings.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import { transactionNow } from '#platform/database/transaction-now.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import { toCodeMailResponse, toUserDetailResponse } from './user-detail-response.js';

/**
 * Members for operators (README §11). An answer with personal data and its audit row share one transaction
 * (operator-access.md OA-R12). The member is read before the row is written: the row holds the operator's
 * view lock until the commit.
 */
export class UsersService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly targetViews: TargetViewAudit,
    private readonly codeMail: BackofficeSettings['codeMail'],
    /** Reaches the user API instances of this database, which close the member's open realtime connections. */
    private readonly sessionEndSignal: SessionEndSignal,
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

  /**
   * Ends every open session of a member. The audit row, the sessions, the member's records and the signal share one Read
   * Committed transaction, so a member that is missing or withdrawn leaves nothing. It is not retried: the operator sends
   * it again and reads how many sessions that ended.
   */
  async endSessions(
    session: AdminRequestSession,
    userId: string,
    reason: BackofficeUserSessionEndReason,
    requestId: string,
  ): Promise<BackofficeUserSessionEndResponse> {
    return this.prisma
      .$transaction(async (tx) => {
        const now = await transactionNow(tx);
        const operatorAuditEventId = await this.audit.record(tx, {
          ...adminActor({ ...session, requestId }),
          action: 'USER_SESSIONS_END',
          targetType: 'USER_ACCOUNT',
          targetId: userId,
          result: 'SUCCEEDED',
          metadata: { reason },
        });
        const { endedSessionCount } = await endMemberSessions(tx, {
          userId,
          operatorAuditEventId,
          now,
          sessionEndSignal: this.sessionEndSignal,
        });
        return { endedSessionCount };
      })
      .catch(refuseMemberState);
  }

  /**
   * Opens one change of a member's college, birth year, campus or gender, who then makes it. The audit row, the chance and the member's account change
   * share one Serializable transaction: two operators, or a withdrawal under way, cannot leave a chance nobody may use.
   * Neither the answer nor the audit holds a value of the four.
   */
  async grantAcademicChange(
    session: AdminRequestSession,
    userId: string,
    { kind, reason }: BackofficeAcademicGrantRequest,
    requestId: string,
  ): Promise<BackofficeAcademicGrantResponse> {
    return this.prisma
      .serializable(async (tx) => {
        const now = await transactionNow(tx);
        const operatorAuditEventId = await this.audit.record(tx, {
          ...adminActor({ ...session, requestId }),
          action: 'USER_ACADEMIC_GRANT',
          targetType: 'USER_ACCOUNT',
          targetId: userId,
          result: 'SUCCEEDED',
          metadata: { kind, reason },
        });
        await grantAcademicChange(tx, { userId, kind, operatorAuditEventId, now });
        return { kind };
      })
      .catch(refuseMemberState);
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

function refuseMemberState(error: unknown): never {
  if (error instanceof MemberSessionEndError || error instanceof MemberAcademicGrantError) {
    throw new BackofficeApiError(
      error.code === 'MEMBER_NOT_FOUND' ? 'not_found' : 'conflict',
      error.message,
    );
  }
  throw error;
}
