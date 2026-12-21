'use client';

import { mePaths, MeScreen, toMeSummary } from '@/screens/settings';
import { readAs, useMember } from './hooks/useMember';
import { GatedPage } from './SignedInGate';

/** The member's own hub's controller (/me). */
export default function MePageClient() {
  const { page, member, retry } = useMember(mePaths.hub);
  return (
    <GatedPage page={page}>
      <MeScreen me={readAs(member, toMeSummary)} onRetry={retry} />
    </GatedPage>
  );
}
