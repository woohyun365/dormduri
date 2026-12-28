import Link from 'next/link';
import { tallPrimaryButton } from '@/screens/ui/controls/buttons';
import { BottomAction } from '@/screens/ui/frame';
import { serviceInquiryAddress } from '@/screens/ui/model/serviceNotices';
import { loginThenPath } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { supportCopy } from '../model/supportCopy';

const { waysToWrite: copy } = supportCopy;

// After the questions, the way to write when none answered. A member goes straight to the writing page, on a phone from a
// button that stands under the thumb; someone not logged in logs in first. Whom that page is no use to (not logged in, or a
// member who owes a reconsent) also has the public address, which they can select and copy, with how soon an answer comes
// (Owner 2026-12-21).
export function WaysToWrite({
  href,
  signedIn,
  mail,
}: {
  /** The writing page, with what it starts from. */
  href: string;
  signedIn: boolean;
  mail: boolean;
}) {
  return (
    <section
      className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-5 border-stroke-subtle md:border-t md:pt-7 ${mail ? 'max-md:border-t max-md:pt-7' : ''}`}
    >
      <h2 className={`text-title-3 font-bold ${mail ? '' : 'max-md:sr-only'}`}>{copy.title}</h2>
      {signedIn ? (
        <div className="max-md:order-last max-md:w-full">
          <BottomAction>
            <Link href={serviceRoute(href)} className={tallPrimaryButton}>
              {supportCopy.write}
            </Link>
          </BottomAction>
        </div>
      ) : (
        <div className="w-full sm:w-auto">
          <Link href={serviceRoute(loginThenPath(href))} className={tallPrimaryButton}>
            {copy.login}
          </Link>
          <p className="sr-only">{copy.loginDetail}</p>
        </div>
      )}
      {mail ? (
        <div className="flex w-full flex-col gap-1">
          <h3 className="text-body font-bold">{copy.mail}</h3>
          <p className="text-body-sm text-fg-muted">{copy.mailDetail}</p>
          <p className="py-1 text-body font-medium break-all">
            <span className="sr-only">{copy.addressLabel} </span>
            <span className="select-all">{serviceInquiryAddress}</span>
          </p>
          <p className="text-body-sm text-fg-muted">{copy.mailReply}</p>
        </div>
      ) : null}
    </section>
  );
}
