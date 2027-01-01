import { landingCopy } from '../../model/landingCopy';
import { LANDING_SURFACE_SECTION_IDS } from '../../model/landingPolicyCopy';
import { SignupLink } from '../actions';
import { HeroAsk } from '../HeroAsk';
import { NoticeLines } from '../NoticeLines';
import { heroNight, wideNightMedia } from '../sceneArt';
import { ScenePicture } from '../ScenePicture';
import { container } from '../sectionStyles';

// The night picture sits in the page's dark palette with a white focus ring. No season badge: the
// landing shows no season D-day (the main page owns it).
// Where the tall cut shows (upright phones), a 12rem bottom padding sets the copy 4rem above the
// middle: centered, the body ran over the moon. The pause toggle under the question box makes the copy
// 3.25rem taller, and on short phones the sign-up note then lands on the bears; the picture's base
// scrim (ScenePicture), and on the living canvas the scene's own shade, holds the contrast there. Upright phones also get 6rem under the copy's full
// screen, so the picture runs past the first screen's bottom edge: iPhone Safari shows the page under its
// floating toolbar and home indicator, below every viewport unit, where the next section showed as a
// band (Owner 2026-11-04). The copy keeps its place; the picture grows a little.
// The header lies on the picture (Header), so the copy starts below it.
export function HeroSection() {
  return (
    <section
      id={LANDING_SURFACE_SECTION_IDS.hero}
      data-film="hero"
      aria-labelledby="tabs-hero-title"
      className="relative isolate overflow-hidden bg-layer-basement film-give-way living:bg-transparent text-fg-neutral focus-on-media [@media(max-aspect-ratio:3/5)]:pb-24"
    >
      <ScenePicture art={heroNight} media={wideNightMedia} scene="night" hero />
      <div
        className={`${container} flex min-h-svh flex-col items-center justify-center gap-6 pt-24 pb-16 text-center [@media(max-aspect-ratio:3/5)]:pb-48`}
      >
        <h1
          id="tabs-hero-title"
          className="max-w-full text-display-3 font-bold break-keep text-lift md:text-display-1"
        >
          {/* Each line rises out of its own clipping box on load; the text keeps full opacity. The
              box clips only during the rise, so the glow on 생활패턴 is not cut into a box. */}
          <span className="block pb-2 line-mask">
            <span className="block text-balance line-rise">{landingCopy.heroTitle.lead}</span>
          </span>
          <span className="block pb-2 line-mask enter-delay-2">
            <span className="block text-balance line-rise enter-delay-2">
              {' '}
              <span className="text-fg-brand text-glow">{landingCopy.heroTitle.accent}</span>
              {landingCopy.heroTitle.rest}
            </span>
          </span>
        </h1>
        <p className="max-w-180 text-body-sm text-fg-muted break-keep text-balance">
          {landingCopy.body}
        </p>
        {/* The question box, the sign-up action and the notices rise together, so nothing overlaps. */}
        <div className="flex w-full flex-col items-center gap-6 card-in enter-delay-4">
          <HeroAsk />
          <SignupLink className="lift-on-hover" />
          <NoticeLines className="text-label text-fg-muted" />
        </div>
      </div>
    </section>
  );
}
