import { Injectable } from '@nestjs/common';
import type { SupportFaqSurface, SupportTicketCategory } from '@repo/database/enums';
import type { SupportFaqDetailResponse, SupportFaqListResponse } from '@repo/shared/support';
import { supportErrors } from '../errors/support.errors.js';
import {
  toSupportFaqDetailResponse,
  toSupportFaqListResponse,
} from '../presenters/support-faq.presenter.js';
import { SupportFaqRepository } from '../repositories/support-faq.repository.js';

@Injectable()
export class SupportFaqQuery {
  constructor(private readonly repository: SupportFaqRepository) {}

  /** `SupportFaqCache` names the surface: a request without one reads the support center. */
  async list(query: {
    surface: SupportFaqSurface;
    category?: SupportTicketCategory | null;
  }): Promise<SupportFaqListResponse> {
    const records = await this.repository.listPublished(query);
    return toSupportFaqListResponse(records);
  }

  async get(articleId: string): Promise<SupportFaqDetailResponse> {
    const record = await this.repository.findPublishedById({
      id: articleId,
      surface: 'SUPPORT_CENTER',
    });
    if (!record) {
      throw supportErrors.faqNotFound();
    }
    return toSupportFaqDetailResponse(record);
  }
}
