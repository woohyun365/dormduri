'use client';

import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { RestrictedScreen, toRestriction, toRestrictionSummary } from '@/screens/safety';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { safetyApi } from './api/safetyApi';
import { useRestrictedOnly } from './hooks/useRestrictedOnly';

// The restriction's controller (/restricted): the page every other page sends a suspended or banned member to
// (AU-R164). The session says that the account is restricted; the measure behind it is read once that is known.
export default function RestrictedPageClient() {
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: servicePaths.restricted });
  const { bar, restricted, leaving, refused } = useRestrictedOnly(session, servicePaths.restricted);
  const { state, retry } = usePageRead(safetyApi.restriction, {
    when: page.signedIn && restricted,
    onRefused: refused,
  });

  if (leaving) return null;
  return (
    <GatedPage page={page}>
      <RestrictedScreen
        summary={session.restriction ? toRestrictionSummary(session.restriction) : null}
        restriction={readAs(
          state,
          ({ notice, measures }) => notice && toRestriction(notice, measures, new Date()),
        )}
        bar={bar}
        onRetry={retry}
      />
    </GatedPage>
  );
}
