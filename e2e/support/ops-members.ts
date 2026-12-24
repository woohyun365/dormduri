import { createAuthE2eAccount, type AuthE2eAccount } from './auth-accounts';
import { queryRunSchema } from './ops-database';

/**
 * Records that a member agreed to every version now asking for consent again. The publication journey
 * (legal-publication.spec.ts) leaves such a terms of service version, and a member without the record goes to the
 * reconsent screen at login and gets no realtime ticket. Without that journey there is no such version and nothing is
 * written, so the operations journeys take the same path either way.
 */
export function agreeToReconsentVersions(email: string): void {
  queryRunSchema(
    `INSERT INTO "LegalAcceptanceRecord" (id, "userId", "documentVersionId", kind, action, source)
     SELECT gen_random_uuid()::text, member.id, version.id, version.kind, 'AGREE', 'RECONSENT'
       FROM "UserAccount" member
       JOIN "LegalDocumentVersion" version
         ON version.kind IN ('TERMS_OF_SERVICE', 'PERSONAL_DATA_COLLECTION_USE_CONSENT', 'AGE_14_OR_ABOVE_NOTICE')
        AND version."consentRequired"
        AND version."publishedAt" <= NOW()
        AND version."withdrawnAt" IS NULL
        AND version."effectiveDate" <= (NOW() AT TIME ZONE 'Asia/Seoul')::date
      WHERE member."emailNormalized" = $1
     ON CONFLICT ("userId", "documentVersionId") DO NOTHING`,
    [email.toLowerCase()],
  );
}

/** A new member who owes no reconsent, for one operations journey. */
export function createOpsMember(label: string): AuthE2eAccount {
  const member = createAuthE2eAccount(label);
  agreeToReconsentVersions(member.email);
  return member;
}
