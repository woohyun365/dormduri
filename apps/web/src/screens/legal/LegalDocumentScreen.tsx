import type { LegalDocumentPageResponse, LegalVersionComparison } from '@repo/legal-contract';
import { quietButton, secondaryButton } from '@/screens/ui/controls/buttons';
import { DocumentBody, Notice, TocOpen } from '@/screens/ui/legal';
import {
  isPublicLegalDocumentKind,
  legalDocumentPaths,
  legalVersionListPaths,
  type PublicLegalDocumentKind,
} from '@/screens/ui/model/legalAddress';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import {
  legalComparisonHeadingId,
  toLegalComparisonView,
  toLegalDocumentView,
  toLegalPageNotices,
  toLegalVersionRows,
  type LegalPageNotice,
} from './model/legalDocumentModel';
import {
  legalDocumentIntros,
  legalDocumentNames,
  legalScreenCopy,
  legalShellCopy,
} from './model/legalScreenCopy';
import { DocumentIntro } from './components/DocumentIntro';
import { InitialHashJump } from './components/InitialHashJump';
import { LastSuccessNotice } from './components/LastSuccessNotice';
import { LegalFrame, legalColumn } from './components/LegalFrame';
import { LegalTitle } from './components/LegalTitle';
import { VersionComparison } from './components/VersionComparison';
import { VersionPicker } from './components/VersionPicker';
import { LegalShellFooter } from './components/shell/LegalShellFooter';
import { LegalShellHeader } from './components/shell/LegalShellHeader';

/** Where the shown version came from: the public reading API, or the copy this Web server last kept. */
export type LegalDocumentSource =
  { readonly kind: 'published' } | { readonly kind: 'last-success'; readonly checkedAt: string };

export type LegalDocumentScreenProps = {
  /** The `/page` answer for the address: the version on screen, every version and the announced one. */
  page: LegalDocumentPageResponse;
  source: LegalDocumentSource;
  /**
   * At a version address (`?version=`), its `/comparison` answer; null when it cannot be read. Left out
   * at the document's own address, which shows neither the change summary nor the changed articles.
   */
  comparison?: LegalVersionComparison | null;
};

// A notice's link never breaks inside. After the one-sentence new-version notice it takes its own line
// below md and follows the sentence from md; a version notice starts each sentence on its own line after
// the label and puts its link on the next one (Owner 2026-11-26).
const linkLook =
  'block w-fit whitespace-nowrap font-medium text-fg-brand underline underline-offset-4 focus-visible:focus-ring';
const noticeLink = `${linkLook} mt-1 md:mt-0 md:ml-2 md:inline`;
const versionNoticeLink = `${linkLook} mt-1`;

function PageNotice({ notice, name }: { notice: LegalPageNotice; name: string }) {
  if (notice.kind === 'scheduled') {
    return (
      <Notice label={legalScreenCopy.scheduledLabel} role="note">
        {`${legalScreenCopy.scheduledNotice(formatLegalDate(notice.appliesFrom), name)} `}
        <a href={notice.href} className={noticeLink}>
          {legalScreenCopy.scheduledLinkLabel}
        </a>
      </Notice>
    );
  }
  const from = formatLegalDate(notice.period.from);
  const [first, ...rest] =
    notice.status === 'scheduled'
      ? legalScreenCopy.viewingScheduledNotice(from)
      : legalScreenCopy.viewingPreviousNotice(
          from,
          formatLegalDate(notice.period.until ?? notice.period.from),
        );
  return (
    <Notice label={legalScreenCopy.versionStatusLabel[notice.status]} role="note">
      <span>{first}</span>
      {rest.map((sentence) => (
        <span key={sentence} className="block">
          {sentence}
        </span>
      ))}
      <a href={notice.currentHref} className={versionNoticeLink}>
        {legalScreenCopy.viewCurrentVersionLabel}
      </a>
    </Notice>
  );
}

// The /privacy and /terms page for one version of the document (D-LU10), one column (Owner 2026-12-28). Reading order
// (G-LU3, 1.3.2): notices → title, effective date and summary → contents → body → at a version address, the articles
// changed from the version before → when the text was last modified. The screen draws what the contract answers and works
// out no version itself (G-LU5).
export function LegalDocumentScreen({ page, source, comparison }: LegalDocumentScreenProps) {
  const kind = page.kind;
  if (!isPublicLegalDocumentKind(kind)) {
    // The routes ask only for the two public documents; any other kind is a contract mismatch.
    throw new Error(`The legal document screen draws the public documents only, not ${kind}.`);
  }
  const view = toLegalDocumentView(page.viewing);
  const name = legalDocumentNames[kind];
  const notices = toLegalPageNotices(kind, page);
  const comparisonView =
    comparison === undefined ? undefined : toLegalComparisonView(comparison, page);
  const hasNotice = notices.length > 0 || source.kind === 'last-success';

  return (
    <LegalFrame className="flex min-h-screen flex-col">
      {/* Not user copy: the Web deploy smoke (infra/user-host/ssm/deploy.sh) keeps a new Web only when
          both documents are marked published. The message screens carry no mark. */}
      <span hidden data-dormduri-legal-source={source.kind} />
      <LegalShellHeader current={kind} />
      <main className={`${legalColumn} py-10 lg:py-16`}>
        <article>
          {hasNotice && (
            <div className="mb-8 space-y-3">
              {notices.map((notice) => (
                <PageNotice key={notice.kind} notice={notice} name={name} />
              ))}
              {source.kind === 'last-success' && <LastSuccessNotice checkedAt={source.checkedAt} />}
            </div>
          )}
          <DocumentIntro
            view={view}
            intro={legalDocumentIntros[kind]}
            versions={
              <VersionPicker
                rows={toLegalVersionRows(kind, page)}
                viewing={page.viewing.versionKey}
                listHref={legalVersionListPaths[kind]}
              />
            }
            changesShown={comparisonView !== undefined}
            comparisonTargetId={
              comparisonView?.state === 'table' ? legalComparisonHeadingId : undefined
            }
          />
          <div className="mt-8">
            <TocOpen items={view.toc} />
          </div>
          <div className="mt-12">
            <DocumentBody blocks={view.blocks} place="page" />
          </div>
          {comparisonView && <VersionComparison view={comparisonView} />}
          <p className="mt-16 text-body-sm text-fg-muted">
            {legalScreenCopy.lastModifiedLabel} {view.lastModifiedDate}
          </p>
        </article>
      </main>
      <LegalShellFooter />
      <InitialHashJump />
    </LegalFrame>
  );
}

// A page with no document: the same header keeps the other document and home in reach; the message
// names the document, says what to do now and where to report it, and the two actions sit right under
// it. Never a blank page (G-LU7).
function LegalMessageScreen({
  kind,
  title,
  description,
  action,
  contactLead,
}: {
  kind: PublicLegalDocumentKind;
  title: string;
  description: string;
  action: { href: string; label: string };
  contactLead: string;
}) {
  return (
    <LegalFrame className="flex min-h-screen flex-col">
      <LegalShellHeader current={kind} />
      <main className={`${legalColumn} py-16 lg:py-24`}>
        <LegalTitle size="message">{title}</LegalTitle>
        <p className="mt-4 text-body text-fg-muted break-keep">{description}</p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          {/* A plain link: the document page asks the server for the whole page again. */}
          <a href={action.href} className={secondaryButton}>
            {action.label}
          </a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the landing opens as a document of its own (screens/landing/README.md). */}
          <a href="/" className={quietButton}>
            {legalScreenCopy.homeActionLabel}
          </a>
        </div>
        <p className="mt-12 border-t border-stroke-subtle pt-6 text-body-sm text-fg-muted break-keep">
          {contactLead}{' '}
          <span className="font-medium break-words text-fg-neutral">
            {legalShellCopy.inquiryAddress}
          </span>
        </p>
      </main>
      <LegalShellFooter />
    </LegalFrame>
  );
}

// The document, or the list of its versions, could not be read and no copy is at hand (G-LU7). Trying again opens the
// same page.
export function LegalUnavailableScreen({
  kind,
  retryHref = legalDocumentPaths[kind],
}: {
  kind: PublicLegalDocumentKind;
  retryHref?: string;
}) {
  return (
    <LegalMessageScreen
      kind={kind}
      title={`${legalDocumentNames[kind]}${legalScreenCopy.unavailableTitleSuffix}`}
      description={legalScreenCopy.unavailableDescription}
      action={{ href: retryHref, label: legalScreenCopy.unavailableRetryLabel }}
      contactLead={legalScreenCopy.contactLead}
    />
  );
}

// A version address with no such version: the route answers 404 and its not-found file draws this
// (G-LU7, D-LU18).
export function LegalVersionNotFoundScreen({ kind }: { kind: PublicLegalDocumentKind }) {
  return (
    <LegalMessageScreen
      kind={kind}
      title={`${legalDocumentNames[kind]}${legalScreenCopy.versionNotFoundTitleSuffix}`}
      description={legalScreenCopy.versionNotFoundDescription}
      action={{ href: legalDocumentPaths[kind], label: legalScreenCopy.viewCurrentVersionLabel }}
      contactLead={legalScreenCopy.versionNotFoundContactLead}
    />
  );
}
