'use client';

import type { ReactNode } from 'react';
import { quietButton } from '../controls/buttons';
import { ResultNote, type AuthPalette } from '../form';
import { ServicePage, type PageBack, type ServicePageLayout } from '../frame/ServicePage';
import { restrictedPageCopy as copy } from '../model/restrictedPageCopy';
import { servicePaths } from '../model/servicePaths';
import { serviceRoute } from './serviceRoute';

/** The bar of a suspended or banned member's page: the logout and how it goes. */
export type RestrictedBar = {
  readonly logout: 'idle' | 'pending' | 'failed';
  readonly onLogout: () => void;
};

/** The way back to the restriction's page, from every other page open to its member. */
export const toRestriction = [
  { href: serviceRoute(servicePaths.restricted), label: copy.name },
] as const;

/**
 * The parts of a suspended or banned member's frame (docs/policies/authentication.md AU-R164): one column, the logo
 * leading back to the restriction, and only the logout in the bar, as every other icon leads to a page the service
 * refuses.
 */
export function restrictedFrame(bar: RestrictedBar) {
  const pending = bar.logout === 'pending';
  return {
    layout: 'single',
    homeHref: serviceRoute(servicePaths.restricted),
    back: toRestriction,
    barActions: (
      <button
        type="button"
        onClick={pending ? undefined : bar.onLogout}
        aria-disabled={pending ? 'true' : undefined}
        className={quietButton}
      >
        {copy.logout}
      </button>
    ),
  } as const;
}

/** How the logout goes, over the page: one that failed says so and the button stays for another try. */
export function LogoutProgress({ logout }: Pick<RestrictedBar, 'logout'>) {
  return (
    <>
      {logout === 'failed' ? (
        <ResultNote
          tone="danger"
          title={copy.logoutFailed.title}
          detail={copy.logoutFailed.detail}
        />
      ) : null}
      <p role="status" className="sr-only">
        {logout === 'pending' ? copy.loggingOut : ''}
      </p>
    </>
  );
}

// The page of a suspended or banned member that no one else opens.
export function RestrictedPage({
  bar,
  layout,
  back,
  eyebrow,
  title,
  reading,
  titleLines,
  palette = 'auto',
  children,
}: {
  bar: RestrictedBar;
  /** The restriction's own page is the wider column of names and values. */
  layout?: Extract<ServicePageLayout, 'single' | 'column'>;
  back?: PageBack;
  /** The state over the title. */
  eyebrow?: ReactNode;
  title: ReactNode;
  /** The title is still being read (ServicePage), and the lines it takes. */
  reading?: boolean;
  titleLines?: 1 | 2;
  palette?: AuthPalette;
  children: ReactNode;
}) {
  const frame = restrictedFrame(bar);
  return (
    <ServicePage
      {...frame}
      layout={layout ?? frame.layout}
      back={back ?? frame.back}
      eyebrow={eyebrow}
      palette={palette}
      title={title}
      reading={reading ? 'title' : false}
      titleLines={titleLines}
    >
      <LogoutProgress logout={bar.logout} />
      {children}
    </ServicePage>
  );
}
