import Link from 'next/link';
import { legalDocumentPaths } from '@/screens/ui/model/legalAddress';
import { serviceIndependentNotice } from '@/screens/ui/model/serviceNotices';
import { legalLinkCopy } from '../model/frameCopy';

const newTabProps = { target: '_blank', rel: 'noopener' } as const;

// Under the login and signup screens: the independent-service notice (docs/policies/service-boundary.md,
// service entry: landing, login, signup) and the legal links, the privacy policy bold (LB-R1). Signup opens them in a
// new tab, as following one would throw away what was typed.
export function AuthServiceFooter({ linksInNewTab = false }: { linksInNewTab?: boolean }) {
  const linkProps = linksInNewTab ? newTabProps : {};
  return (
    <div className="flex flex-col items-center gap-1 text-center text-label text-fg-quiet">
      <p>{serviceIndependentNotice}</p>
      <nav aria-label={legalLinkCopy.name} className="flex gap-4.5">
        <Link
          href={legalDocumentPaths.TERMS_OF_SERVICE}
          {...linkProps}
          className="inline-flex min-h-target-min items-center underline-offset-4 hover:underline focus-visible:focus-ring"
        >
          {legalLinkCopy.terms}
          {linksInNewTab ? <span className="sr-only"> ({legalLinkCopy.newTab})</span> : null}
        </Link>
        <Link
          href={legalDocumentPaths.PRIVACY_POLICY}
          {...linkProps}
          className="inline-flex min-h-target-min items-center font-bold text-fg-neutral underline-offset-4 hover:underline focus-visible:focus-ring"
        >
          {legalLinkCopy.privacy}
          {linksInNewTab ? <span className="sr-only"> ({legalLinkCopy.newTab})</span> : null}
        </Link>
      </nav>
    </div>
  );
}
