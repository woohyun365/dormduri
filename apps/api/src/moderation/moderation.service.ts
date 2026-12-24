import { Injectable } from '@nestjs/common';
import {
  getNicknamePolicyError,
  getPublicTextError,
  type ModerationTermsByCategory,
  type NicknamePolicyOptions,
  type PublicTextSurface,
} from '@repo/moderation-util';
import { ModerationRepository } from './moderation.repository.js';

const MODERATION_CACHE_TTL_MS = 60_000;

@Injectable()
export class ModerationService {
  private cache = new Map<string, { expiresAt: number; terms: ModerationTermsByCategory }>();

  constructor(private readonly moderationRepository: ModerationRepository) {}

  async moderatePublicText(
    value: string,
    surface: PublicTextSurface,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const error = getPublicTextError(value, surface, await this.getTerms(surface));
    return error ? { ok: false, error } : { ok: true };
  }

  async validateNicknamePolicy(
    nickname: string,
    options: NicknamePolicyOptions = {},
  ): Promise<string | null> {
    return getNicknamePolicyError(nickname, await this.getTerms('nickname'), options);
  }

  private async getTerms(surface: PublicTextSurface): Promise<ModerationTermsByCategory> {
    const cacheKey = surface;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.terms;
    }

    const terms = await this.moderationRepository.findActiveTerms(surface);

    this.cache.set(cacheKey, {
      expiresAt: Date.now() + MODERATION_CACHE_TTL_MS,
      terms,
    });

    return terms;
  }
}
