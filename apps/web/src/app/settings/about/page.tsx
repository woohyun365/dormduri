import type { Metadata } from 'next';
import { AboutScreen, buildVersion, settingsPaths } from '@/screens/settings';
import SignedInGate from '@/settings/SignedInGate';

export const metadata: Metadata = { title: '서비스 정보' };

// Drawn once at build time: the version is the build's own.
export const dynamic = 'force-static';

export default function AboutPage() {
  return (
    <SignedInGate path={settingsPaths.about}>
      <AboutScreen version={buildVersion(process.env.NEXT_PUBLIC_WEB_RELEASE)} />
    </SignedInGate>
  );
}
