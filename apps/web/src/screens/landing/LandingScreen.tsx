import type { LegalRevisionNotice } from '@repo/legal-contract';
import type { BrandLogoTone } from '@/screens/ui/brand';
import { DocumentBackground } from '@/screens/ui/frame/DocumentBackground';
import { RevisionNoticeBand } from '@/screens/ui/frame/RevisionNoticeBand';
import { toRevisionLines } from '@/screens/ui/model/revisionNotices';
import type { FaqItem } from './components/FaqAccordion';
import { LandingFrame } from './components/LandingFrame';
import { LandingVisitAnalytics } from './components/LandingVisitAnalytics';
import { BeforeSection } from './components/sections/BeforeSection';
import { ClosingSection } from './components/sections/ClosingSection';
import { FaqSection } from './components/sections/FaqSection';
import { Footer } from './components/sections/Footer';
import { Header } from './components/sections/Header';
import { HeroSection } from './components/sections/HeroSection';
import { ItemsSection } from './components/sections/ItemsSection';
import { NoticesSection } from './components/sections/NoticesSection';
import { RoomSection } from './components/sections/RoomSection';
import { SeasonSection } from './components/sections/SeasonSection';
import { StepsSection } from './components/sections/StepsSection';
import { container } from './components/sectionStyles';

// The landing on the Glide structure (glideapps.com), drawn dark only. In page order: what the service is, how it differs from the old way, what
// it compares, the three steps, the season, the notices, questions, and sign-up again. The `/` route
// renders it. Server render by default; the client parts are the page frame (scroll
// entrance), the hero question box, the overlapping windows, the lifestyle cards and the document
// background (html and body take the frame's background while the landing is on screen). With a legal
// document revision announced, a full-width line above the header names it (D-LU17); without one the
// page is as it was.

export function LandingScreen({
  logo = 'color',
  revisionNotices = [],
  faqs = [],
}: {
  /** Mark on the header and footer. */
  logo?: BrandLogoTone;
  /** The public reading API's announced versions (`/api/legal/revision-notices`), read per request. */
  revisionNotices?: readonly LegalRevisionNotice[];
  /** The questions published for the landing, read per request; without one the page has no questions section. */
  faqs?: readonly FaqItem[];
}) {
  return (
    <LandingFrame className="min-h-screen">
      {/* The night behind the page, drawn once the page has loaded (components/film). */}
      <canvas
        aria-hidden="true"
        data-scene="night"
        className="pointer-events-none fixed inset-x-0 top-0 -z-10 w-full opacity-0 film-sky living:opacity-100"
      />
      <RevisionNoticeBand lines={toRevisionLines(revisionNotices)} inner={container} />
      <Header logo={logo} />
      <main>
        <HeroSection />
        <BeforeSection />
        <RoomSection />
        <ItemsSection />
        <StepsSection />
        <SeasonSection />
        <NoticesSection />
        <FaqSection items={faqs} />
        <ClosingSection />
      </main>
      <Footer logo={logo} />
      <LandingVisitAnalytics />
      <DocumentBackground />
    </LandingFrame>
  );
}
