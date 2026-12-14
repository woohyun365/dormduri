import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { LegalDocumentKind } from '@repo/legal-contract';
import {
  loadLegalDocumentPage,
  loadLegalVersionComparison,
} from '@/legal/api/legal-document.server';
import { LEGAL_VERSION_CHECK_HEADER } from '@/legal/api/legal-version-address.server';
import {
  LegalDocumentScreen,
  LegalUnavailableScreen,
  LegalVersionNotFoundScreen,
} from '@/screens/legal';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '개인정보 처리방침',
  description: '돔두리가 개인정보를 처리하고 보호하는 기준을 확인합니다.',
};

const kind = LegalDocumentKind.PRIVACY_POLICY;

// `?version=YYYY-MM-DD` opens that version; the loader answers a malformed value as an unknown version.
// A version address with no such version answers 404 with the version-not-found page (D-LU18): Proxy finds it
// first and the page draws it in the server HTML (#1018); for a client navigation, which Proxy does not check,
// the page's notFound() answers and not-found.tsx draws it. With no document to show, the unavailable page; the
// source mark on a shown document is the Web deploy smoke's (infra/user-host/ssm/deploy.sh), drawn by the screen.
export default async function PrivacyPage({
  searchParams,
}: {
  searchParams: Promise<{ version?: string | string[] }>;
}) {
  const { version } = await searchParams;
  // Proxy checked this version address (#1018): a missing version answered 404, so draw that page here, in the server
  // HTML; when the API did not answer the check, answer from the kept copy without waiting for the API again.
  const check = version === undefined ? null : (await headers()).get(LEGAL_VERSION_CHECK_HEADER);
  if (check === 'missing') return <LegalVersionNotFoundScreen kind={kind} />;
  const result = await loadLegalDocumentPage(
    kind,
    version,
    ...(check === 'unanswered' ? [{ lastSuccess: 'only' as const }] : []),
  );
  if (result.status === 'version-not-found' && version !== undefined) notFound();
  if (result.status !== 'published' && result.status !== 'last-success') {
    return <LegalUnavailableScreen kind={kind} />;
  }

  // Only a version address shows the articles that version changed; the document's own address links there from its
  // version list (legal-basis LB-R10). A page from the kept copy means the API did not answer: the comparison comes
  // from the kept copy too, so the first response waits for the API at most once, not twice.
  const comparison =
    version === undefined
      ? undefined
      : await loadLegalVersionComparison(
          kind,
          result.data.viewing.versionKey,
          ...(result.status === 'last-success' ? [{ lastSuccess: 'only' as const }] : []),
        );
  return (
    <LegalDocumentScreen
      page={result.data}
      source={
        result.status === 'published'
          ? { kind: 'published' }
          : { kind: 'last-success', checkedAt: result.checkedAt }
      }
      comparison={comparison && ('data' in comparison ? comparison.data : null)}
    />
  );
}
