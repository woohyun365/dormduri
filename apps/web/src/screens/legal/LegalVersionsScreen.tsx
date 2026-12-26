import type { LegalDocumentPageResponse } from '@repo/legal-contract';
import { PageTrail } from '@/screens/ui/frame';
import {
  isPublicLegalDocumentKind,
  legalDocumentPaths,
  type PublicLegalDocumentKind,
} from '@/screens/ui/model/legalAddress';
import { LastSuccessNotice } from './components/LastSuccessNotice';
import { LegalFrame } from './components/LegalFrame';
import { VersionTable } from './components/VersionTable';
import { LegalShellFooter } from './components/shell/LegalShellFooter';
import { LegalShellHeader } from './components/shell/LegalShellHeader';
import type { LegalDocumentSource } from './LegalDocumentScreen';
import { toLegalVersionRows } from './model/legalDocumentModel';
import { legalDocumentNames, legalScreenCopy } from './model/legalScreenCopy';

const documentTrail = (kind: PublicLegalDocumentKind) =>
  [{ href: legalDocumentPaths[kind], label: legalDocumentNames[kind] }] as const;

// The /privacy/versions and /terms/versions page: every version of the document with its period and what it
// changed; the document's end leads here (LB-R6, LB-R10, Owner 2026-12-26). The title starts where the document's own title does.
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
      <div className="mx-auto w-full max-w-page flex-1 px-gutter py-10 lg:py-14">
        <div className="flex max-w-reading flex-col gap-4">
          <PageTrail trail={documentTrail(kind)} />
          <main className="space-y-6">
            <h1 className="text-title-1 font-bold">{legalScreenCopy.versionListTitle}</h1>
            {source.kind === 'last-success' && <LastSuccessNotice checkedAt={source.checkedAt} />}
            <VersionTable rows={toLegalVersionRows(kind, page)} />
          </main>
        </div>
      </div>
      <LegalShellFooter />
    </LegalFrame>
  );
}
