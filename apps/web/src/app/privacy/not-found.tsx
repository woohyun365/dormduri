import type { Metadata } from 'next';
import { LegalDocumentKind } from '@repo/legal-contract';
import { LegalVersionNotFoundScreen } from '@/screens/legal';

// A version address (/privacy?version=…) whose version does not exist, when page.tsx calls notFound() (Proxy did not
// find it first, #1018): the answer is 404 with noindex and this file draws the page (D-LU18). A 404 answer takes
// its metadata from this file, so the tab keeps the page's title.
export const metadata: Metadata = { title: '개인정보 처리방침' };

export default function PrivacyVersionNotFound() {
  return <LegalVersionNotFoundScreen kind={LegalDocumentKind.PRIVACY_POLICY} />;
}
