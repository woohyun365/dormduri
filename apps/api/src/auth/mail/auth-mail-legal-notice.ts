import type { LegalDocumentKind } from '@repo/legal-contract';
import type { AuthMailInput } from './auth-mail-content.js';

// The revision notice mail of one approved significant legal version (legal-basis LB-R10). The
// envelope carries the document kind, the effective date and the change summary; the name and the
// address follow from the kind when the mail is rendered.

/**
 * The site the revision notice links to: a constant, not an env value, so development and test mails
 * link there too.
 */
export const LEGAL_NOTICE_SITE_ORIGIN = 'https://dormduri.com';

/** The names the Web Legal screens and the backoffice labels give the four documents. */
export const LEGAL_NOTICE_DOCUMENT_NAMES: Readonly<Record<LegalDocumentKind, string>> = {
  TERMS_OF_SERVICE: '이용약관',
  PRIVACY_POLICY: '개인정보 처리방침',
  PERSONAL_DATA_COLLECTION_USE_CONSENT: '개인정보 수집·이용 동의',
  AGE_14_OR_ABOVE_NOTICE: '만 14세 이상 확인',
};

// The public pages of the Web (legalDocumentPaths). The two documents without one get the same mail
// without the link.
const LEGAL_NOTICE_DOCUMENT_PATHS: Readonly<Partial<Record<LegalDocumentKind, string>>> = {
  TERMS_OF_SERVICE: '/terms',
  PRIVACY_POLICY: '/privacy',
};

export type LegalRevisionNoticeContent = {
  documentKind: LegalDocumentKind;
  /** The version's effective date, YYYY-MM-DD (KST), which is also its public version key. */
  appliesFrom: string;
  changeSummary: string;
};

export function legalRevisionNoticeMailInput(
  notice: LegalRevisionNoticeContent,
): Extract<AuthMailInput, { kind: 'LEGAL_REVISION_NOTICE' }> {
  const path = LEGAL_NOTICE_DOCUMENT_PATHS[notice.documentKind];
  return {
    kind: 'LEGAL_REVISION_NOTICE',
    documentName: LEGAL_NOTICE_DOCUMENT_NAMES[notice.documentKind],
    appliesFrom: notice.appliesFrom,
    changeSummary: notice.changeSummary,
    // A scheduled version opens at ?version=<effective date> before and after it takes effect.
    versionUrl: path ? `${LEGAL_NOTICE_SITE_ORIGIN}${path}?version=${notice.appliesFrom}` : null,
  };
}
