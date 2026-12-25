'use client';

import type { ReactNode } from 'react';
import { quietButton } from '../controls/buttons';
import { FormMessage, type AuthPalette } from '../form';
import { ServicePage, type PageBack } from '../frame/ServicePage';
import { restrictedPageCopy as copy } from '../model/restrictedPageCopy';
import { servicePaths } from '../model/servicePaths';
import { serviceRoute } from './serviceRoute';

/** The bar of a suspended or banned member's page: the logout and how it goes. */
export type RestrictedBar = {
  readonly logout: 'idle' | 'pending' | 'failed';
  readonly onLogout: () => void;
};

/** The way back to the restriction's page, from every other page open to its member. */
const toRestriction = { href: serviceRoute(servicePaths.restricted), label: copy.name } as const;

// The page of a suspended or banned member (docs/policies/authentication.md AU-R164): one column, the logo leading back
// to the restriction, and only the logout in the bar, as every other icon leads to a page the service refuses. A logout
// that failed says so over the page and keeps the button for another try.
export function RestrictedPage({
  bar,
  back = toRestriction,
  title,
  description,
  topNotice,
  palette = 'auto',
  children,
}: {
  bar: RestrictedBar;
  back?: PageBack;
  title: string;
  description?: ReactNode;
  topNotice?: (width: string) => ReactNode;
  palette?: AuthPalette;
  children: ReactNode;
}) {
  const pending = bar.logout === 'pending';
  return (
    <ServicePage
      layout="single"
      palette={palette}
      homeHref={serviceRoute(servicePaths.restricted)}
      back={back}
      topNotice={topNotice}
      barActions={
        <button
          type="button"
          onClick={pending ? undefined : bar.onLogout}
          aria-disabled={pending ? 'true' : undefined}
          className={quietButton}
        >
          {copy.logout}
        </button>
      }
      title={title}
      description={description}
    >
      {bar.logout === 'failed' ? <FormMessage>{copy.logoutFailed}</FormMessage> : null}
      <p role="status" className="sr-only">
        {pending ? copy.loggingOut : ''}
      </p>
      {children}
    </ServicePage>
  );
}
