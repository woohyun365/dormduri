import { LogIn, Mail, PencilLine } from 'lucide-react';
import { PageSection } from '@/screens/ui/frame';
import { ItemList, ItemRow } from '@/screens/ui/list';
import { serviceInquiryAddress } from '@/screens/ui/model/serviceNotices';
import { loginThenPath } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { supportCopy } from '../model/supportCopy';

const { waysToWrite: copy } = supportCopy;

// After the questions, the ways to write when none answered, as rows of one list (Owner 2026-12-21): the writing page (a
// member goes straight to it, someone not logged in logs in first) and, for someone the page is no use to (not logged
// in, a suspended account), the public inquiry address, which they can select and copy, with how soon an answer comes
// (Owner PC3-Q30, SPR-Q4).
export function WaysToWrite({
  form,
  mail = false,
}: {
  /** The writing page's address and who goes there; none where the page has its own write action. */
  form?: { readonly href: string; readonly signedIn: boolean };
  mail?: boolean;
}) {
  return (
    <PageSection title={copy.title}>
      <ItemList label={copy.name}>
        {form?.signedIn ? (
          <ItemRow
            href={serviceRoute(form.href)}
            icon={PencilLine}
            title={supportCopy.write}
            description={copy.formDetail}
          />
        ) : form ? (
          <ItemRow
            href={serviceRoute(loginThenPath(form.href))}
            icon={LogIn}
            title={copy.login}
            description={copy.loginDetail}
          />
        ) : null}
        {mail ? (
          <ItemRow
            icon={Mail}
            title={copy.mail}
            description={
              <>
                {copy.mailDetail}
                <span className="block py-1 font-medium break-all text-fg-neutral">
                  <span className="sr-only">{copy.addressLabel} </span>
                  <span className="select-all">{serviceInquiryAddress}</span>
                </span>
              </>
            }
            meta={copy.mailReply}
          />
        ) : null}
      </ItemList>
    </PageSection>
  );
}
