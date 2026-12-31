import { Injectable } from '@nestjs/common';
import {
  ACCOUNT_WITHDRAWAL_ALREADY_RUN_CODE,
  type AccountWithdrawalCancelled,
  type AccountWithdrawalRequested,
} from '@repo/account-contract';
import { judgeWithdrawalRequest } from '@repo/support-data-access';
import { PrismaService } from '#platform/database/prisma.service.js';
import { conflictError } from '#platform/http/api-error.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { AuthPasswordVerifier } from '../../auth/application/auth-password-verifier.service.js';
import { AccountPasswordAdmission } from '../../auth/credentials/account-password-admission.service.js';
import { AccountDeletionService } from '../account-deletion/account-deletion.service.js';
import { assertAccountDeletionPasswordMatches } from '../account-deletion/account-deletion-precondition.policy.js';
import { WithdrawalRequestRegistry } from '../ports/withdrawal-request.port.js';

/** The member and the operators write to a request a few times a day, so a second read already meets it at rest. */
const CANCEL_ATTEMPTS = 3;

/**
 * The withdrawal a restricted member asks the operators for, and takes back until one of them runs it
 * (docs/policies/incident-enforcement.md IE-R8). The run and the cancel cannot meet in one transaction: the API's own
 * role does not read the operators' runs, and the role that does cannot write inquiries. The run moves the time of every
 * open request in its transaction, so a cancel that read them before closes none and is judged again.
 */
@Injectable()
export class WithdrawalRequestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accountDeletion: AccountDeletionService,
    private readonly admission: AccountPasswordAdmission,
    private readonly passwordVerifier: AuthPasswordVerifier,
    private readonly requests: WithdrawalRequestRegistry,
  ) {}

  async request(
    member: AuthenticatedUserContext,
    password: string,
  ): Promise<AccountWithdrawalRequested> {
    if (!member.restriction) {
      throw conflictError(
        'ACCOUNT_WITHDRAWAL_NOT_RESTRICTED',
        '이용이 제한되지 않은 계정은 탈퇴 화면에서 바로 탈퇴할 수 있습니다.',
      );
    }
    await this.admission.assertAllowed(member.id);
    const { passwordHash } = await this.prisma.userPasswordCredential.findUniqueOrThrow({
      where: { userId: member.id },
      select: { passwordHash: true },
    });
    assertAccountDeletionPasswordMatches(
      await this.passwordVerifier.verifyAccountPassword(passwordHash, password),
    );
    return { ticketId: await this.requests.send(member) };
  }

  async cancel(userId: string): Promise<AccountWithdrawalCancelled> {
    for (let attempt = 1; attempt <= CANCEL_ATTEMPTS; attempt += 1) {
      // The requests are read before the run: a run that comes after this read moves them.
      const open = await this.requests.readOpen(userId);
      const verdict = judgeWithdrawalRequest({
        asked: open.length > 0,
        movedSinceRead: false,
        run: await this.accountDeletion.readWithdrawalRun(userId),
      });
      if (verdict === 'ALREADY_RUN') {
        throw conflictError(
          ACCOUNT_WITHDRAWAL_ALREADY_RUN_CODE,
          '운영팀이 이미 탈퇴를 실행해 요청을 철회할 수 없습니다.',
        );
      }
      if (verdict === 'NOT_ASKED') {
        throw conflictError('ACCOUNT_WITHDRAWAL_NOT_REQUESTED', '철회할 탈퇴 요청이 없습니다.');
      }
      if (await this.requests.close(userId, open)) return { cancelled: true };
    }
    throw conflictError(
      'ACCOUNT_WITHDRAWAL_REQUEST_CHANGED',
      '탈퇴 요청이 그사이 바뀌었습니다. 다시 시도해 주세요.',
    );
  }
}
