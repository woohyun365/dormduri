import type { LegalDocumentPageResponse } from '@repo/legal-contract';
import { PageTrail } from '@/screens/ui/frame';
import {
  isPublicLegalDocumentKind,
  legalDocumentPaths,
  type PublicLegalDocumentKind,
} from '@/screens/ui/model/legalAddress';
import { LastSuccessNotice } from './components/LastSuccessNotice';
import { LegalFrame, legalColumn } from './components/LegalFrame';
import { VersionList } from './components/VersionList';
import { LegalShellFooter } from './components/shell/LegalShellFooter';
import { LegalShellHeader } from './components/shell/LegalShellHeader';
import type { LegalDocumentSource } from './LegalDocumentScreen';
import { toLegalVersionRows } from './model/legalDocumentModel';
import { legalDocumentNames, legalScreenCopy } from './model/legalScreenCopy';

const documentTrail = (kind: PublicLegalDocumentKind) =>
  [{ href: legalDocumentPaths[kind], label: legalDocumentNames[kind] }] as const;

// The /privacy/versions and /terms/versions page: every version of the document with its period and what it changed; the
// date picker of the document leads here (LB-R6, LB-R10, Owner 2026-12-28). It keeps the document's own column and title size.
export function LegalVersionsScreen({
  page,
  source,
}: {
  /** The `/page` answer of the document's own address. */
  page: LegalDocumentPageResponse;
  source: LegalDocumentSource;
}) {
  const kind = page.kind;
  if (!isPublicLegalDocumentKind(kind)) {
    // The routes ask only for the two public documents; any other kind is a contract mismatch.
    throw new Error(`The version list draws the public documents only, not ${kind}.`);
  }
  return (
    <LegalFrame className="flex min-h-screen flex-col">
      <LegalShellHeader current={kind} marks="true" />
      <div className={`${legalColumn} flex flex-col gap-4 py-10 lg:py-16`}>
        <PageTrail trail={documentTrail(kind)} />
        <main>
          <h1 className="text-display-3 sm:text-display-2">{legalScreenCopy.versionListTitle}</h1>
          {source.kind === 'last-success' && (
            <div className="mt-6">
              <LastSuccessNotice checkedAt={source.checkedAt} />
            </div>
          )}
          <VersionList rows={toLegalVersionRows(kind, page)} />
        </main>
      </div>
      <LegalShellFooter />
    </LegalFrame>
  );
}
