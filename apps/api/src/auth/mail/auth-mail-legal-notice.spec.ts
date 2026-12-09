import { describe, expect, it } from 'vitest';
import {
  LEGAL_NOTICE_DOCUMENT_NAMES,
  LEGAL_NOTICE_SITE_ORIGIN,
  legalRevisionNoticeMailInput,
} from './auth-mail-legal-notice.js';

const notice = { appliesFrom: '2026-09-01', changeSummary: '주요 변경: 위탁을 더했다.' };

describe('legalRevisionNoticeMailInput', () => {
  it('names the four documents as the Web Legal screens and the backoffice labels do', () => {
    expect(LEGAL_NOTICE_DOCUMENT_NAMES).toEqual({
      TERMS_OF_SERVICE: '이용약관',
      PRIVACY_POLICY: '개인정보 처리방침',
      PERSONAL_DATA_COLLECTION_USE_CONSENT: '개인정보 수집·이용 동의',
      AGE_14_OR_ABOVE_NOTICE: '만 14세 이상 확인',
    });
  });

  it.each([
    ['TERMS_OF_SERVICE', 'https://dormduri.com/terms?version=2026-09-01'],
    ['PRIVACY_POLICY', 'https://dormduri.com/privacy?version=2026-09-01'],
  ] as const)('%s links to its public version page at the constant site', (documentKind, url) => {
    expect(LEGAL_NOTICE_SITE_ORIGIN).toBe('https://dormduri.com');
    expect(legalRevisionNoticeMailInput({ ...notice, documentKind })).toEqual({
      kind: 'LEGAL_REVISION_NOTICE',
      documentName: LEGAL_NOTICE_DOCUMENT_NAMES[documentKind],
      appliesFrom: '2026-09-01',
      changeSummary: notice.changeSummary,
      versionUrl: url,
    });
  });

  it.each(['PERSONAL_DATA_COLLECTION_USE_CONSENT', 'AGE_14_OR_ABOVE_NOTICE'] as const)(
    '%s has no public page, so the mail has no address',
    (documentKind) => {
      expect(legalRevisionNoticeMailInput({ ...notice, documentKind }).versionUrl).toBeNull();
    },
  );
});
