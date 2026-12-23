import {
  findMemberIdByEmail,
  findMemberIdByNickname,
  readMemberDetail,
} from '@repo/account-data-access';
import type {
  BackofficeUserDetailResponse,
  BackofficeUserLookupRequest,
  BackofficeViewPurpose,
} from '@repo/shared/backoffice';
import type { TargetViewAudit } from '../audit/target-view-audit.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '../platform/database/backoffice-prisma.js';
import { transactionNow } from '../platform/database/transaction-now.js';
import { BackofficeApiError } from '../platform/http/api-error.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import { toUserDetailResponse } from './user-detail-response.js';

/**
 * Members for operators (README §11). Each answer holds personal data, so the read and its audit row share one
 * transaction (operator-access.md OA-R12). The member is read before the row is written: the row holds the operator's
 * view lock until the commit.
 */
export class UsersService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly targetViews: TargetViewAudit,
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

  private async read(
    tx: BackofficeTransaction,
    userId: string,
  ): Promise<BackofficeUserDetailResponse | null> {
    const member = await readMemberDetail(tx, userId, await transactionNow(tx));
    return member && toUserDetailResponse(member);
  }
}
