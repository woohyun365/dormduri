import type { Metadata } from 'next';
import { AboutScreen, buildVersion, settingsPaths } from '@/screens/settings';
import { readOpenSourceLicenses } from '@/settings/server/openSourceLicenses';
import SignedInGate from '@/settings/SignedInGate';

export const metadata: Metadata = { title: '서비스 정보' };

// Drawn once at build time: the license list is the one the build wrote.
export const dynamic = 'force-static';

export default async function AboutPage() {
  const licenses = await readOpenSourceLicenses();
  return (
    <SignedInGate path={settingsPaths.about}>
      <AboutScreen
        version={buildVersion(process.env.NEXT_PUBLIC_WEB_RELEASE)}
        licenses={licenses}
      />
    </SignedInGate>
  );
}
