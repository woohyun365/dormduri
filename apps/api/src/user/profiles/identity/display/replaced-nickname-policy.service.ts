import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { getErrorMessage } from '@repo/moderation-util';
import { NicknameMeasureRegistry } from '../../ports/nickname-measure.port.js';
import { findNicknameReplacementMeasureIds } from '../audit/display-identity-nickname-audit.repository.js';
import {
  DisplayIdentityNicknamePolicyError,
  type ParsedDisplayIdentityNickname,
} from './display-identity-nickname-policy.service.js';

/**
 * Keeps a member from taking back the nickname an operator replaced (docs/policies/community-safety.md CS-R9). The
 * refusal reads as a blocked word does. Another member may take it, and a restored measure refuses nothing.
 */
@Injectable()
export class ReplacedNicknamePolicy {
  constructor(private readonly measures: NicknameMeasureRegistry) {}

  async assertNotReplaced(
    client: Pick<
      Prisma.TransactionClient,
      'userDisplayIdentityNicknameChangeEvent' | 'contentMeasure'
    >,
    userId: string,
    { normalized }: Pick<ParsedDisplayIdentityNickname, 'normalized'>,
  ): Promise<void> {
    const measureIds = await findNicknameReplacementMeasureIds(client, { userId, normalized });
    if (measureIds.length > 0 && (await this.measures.isAnyStanding(client, measureIds))) {
      throw new DisplayIdentityNicknamePolicyError(
        'MODERATION_REJECTED',
        getErrorMessage('nickname'),
      );
    }
  }
}
