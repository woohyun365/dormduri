import { legalPendingConsentsResponseSchema, type LegalPendingConsent } from '@repo/legal-contract';
import { invalidAnswer, refusalOf, type AccountResult } from './account-result';
import { requestJson } from './request-json';
import { withSessionRenewal } from './session-renewal';

type Body = Record<string, unknown> & { retryAfterSeconds?: number };

// The reconsent screen's calls through the BFF (/api/legal/consents*, which the reconsent gate lets a member who owes
// consent reach, AU-R156): the documents owed, and the consent to the versions the screen showed, which answers what
// is still owed. A 401 is asked of the session check once first, as the access cookie may only have expired
// (./session-renewal.ts).
export const reconsentApi = {
  getPending: (signal?: AbortSignal): Promise<AccountResult<LegalPendingConsent[]>> =>
    withSessionRenewal(
      async () => {
        const { status, data, retryAfterSeconds } = await requestJson<Body>(
          '/api/legal/consents/pending',
          { method: 'GET', cache: 'no-store', signal },
        );
        if (status >= 400) return refusalOf(status, data, retryAfterSeconds);
        const parsed = legalPendingConsentsResponseSchema.safeParse(data);
        return parsed.success ? { ok: true, data: parsed.data.pending } : invalidAnswer;
      },
      { signal, waits: true },
    ),

  record: (documentVersionIds: readonly string[]): Promise<AccountResult<LegalPendingConsent[]>> =>
    withSessionRenewal(async () => {
      const { status, data, retryAfterSeconds } = await requestJson<Body>('/api/legal/consents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentVersionIds }),
      });
      if (status >= 400) return refusalOf(status, data, retryAfterSeconds);
      const parsed = legalPendingConsentsResponseSchema.safeParse(data);
      return parsed.success ? { ok: true, data: parsed.data.pending } : invalidAnswer;
    }),
};
