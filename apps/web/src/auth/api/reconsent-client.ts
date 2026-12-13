import { legalPendingConsentsResponseSchema, type LegalPendingConsent } from '@repo/legal-contract';
import { invalidAnswer, refusalOf, type AccountResult } from './account-result';
import { requestJson } from './request-json';

type Body = Record<string, unknown> & { retryAfterSeconds?: number };

// The reconsent screen's calls through the BFF (/api/legal/consents*, which the reconsent gate lets a member who owes
// consent reach, AU-R156): the documents owed, and the consent to the versions the screen showed, which answers what
// is still owed.
export const reconsentApi = {
  getPending: async (signal?: AbortSignal): Promise<AccountResult<LegalPendingConsent[]>> => {
    const { status, data, retryAfterSeconds } = await requestJson<Body>(
      '/api/legal/consents/pending',
      { method: 'GET', cache: 'no-store', signal },
    );
    if (status >= 400) return refusalOf(status, data, retryAfterSeconds);
    const parsed = legalPendingConsentsResponseSchema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data.pending } : invalidAnswer;
  },

  record: async (
    documentVersionIds: readonly string[],
  ): Promise<AccountResult<LegalPendingConsent[]>> => {
    const { status, data, retryAfterSeconds } = await requestJson<Body>('/api/legal/consents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ documentVersionIds }),
    });
    if (status >= 400) return refusalOf(status, data, retryAfterSeconds);
    const parsed = legalPendingConsentsResponseSchema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data.pending } : invalidAnswer;
  },
};
