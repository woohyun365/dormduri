import type { Metadata } from 'next';
import { AboutScreen, buildVersion, settingsPaths } from '@/screens/settings';
import SignedInGate from '@/settings/SignedInGate';

export const metadata: Metadata = { title: '서비스 정보' };

export default function AboutPage() {
  return (
    <SignedInGate path={settingsPaths.about}>
      <AboutScreen version={buildVersion(process.env.NEXT_PUBLIC_WEB_RELEASE)} />
    </SignedInGate>
  );
}
