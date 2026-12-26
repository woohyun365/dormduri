import type { Metadata } from 'next';
import { LegalDocumentKind } from '@repo/legal-contract';
import { loadLegalDocumentPage } from '@/legal/api/legal-document.server';
import { LegalUnavailableScreen, LegalVersionsScreen } from '@/screens/legal';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '개인정보 처리방침 판 목록',
  description: '돔두리 개인정보 처리방침의 모든 판과 시행 기간을 확인합니다.',
};

const kind = LegalDocumentKind.PRIVACY_POLICY;

// Every version of the document (LB-R6). The answer of the document's own address already names them all; without the
// API the list comes from the copy this server kept of it.
export default async function PrivacyVersionsPage() {
  const result = await loadLegalDocumentPage(kind, undefined);
  if (result.status !== 'published' && result.status !== 'last-success') {
    return <LegalUnavailableScreen kind={kind} retryHref="/privacy/versions" />;
  }
  return (
    <LegalVersionsScreen
      page={result.data}
      source={
        result.status === 'published'
          ? { kind: 'published' }
          : { kind: 'last-success', checkedAt: result.checkedAt }
      }
    />
  );
}
