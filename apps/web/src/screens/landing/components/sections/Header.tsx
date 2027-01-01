import { BrandLogo, type BrandLogoTone } from '@/screens/ui/brand';
import { landingCopy } from '../../model/landingCopy';
import { LoginLink, SignupLink } from '../actions';
import { HomeLink } from '../HomeLink';
import { container } from '../sectionStyles';

// Logo (a link home, back to the top of this page), 로그인 and 시작하기 at every width: no section
// menu (the hero question box leads to the sections). It takes no room of its own: on the first screen the
// picture runs up behind it (at-top), and it gets its background as the first words come up to it.
export function Header({ logo }: { logo: BrandLogoTone }) {
  return (
    <header className="sticky top-0 z-20 -mb-16 flex min-h-16 items-center border-b border-stroke-subtle bg-layer-basement film-give-way at-top:border-transparent at-top:bg-transparent">
      {/* Below sm the gaps and the pill padding shrink so the logo, 로그인 and 시작하기 fit one line
          at 320px; nowrap keeps a word from breaking in the middle. With enlarged text the two links
          take a line of their own under the logo. */}
      <div
        className={`${container} flex flex-wrap items-center justify-between gap-x-3 sm:gap-x-6`}
      >
        <HomeLink className="flex min-h-target-primary shrink-0 items-center rounded-control focus-visible:focus-ring">
          <BrandLogo tone={logo} />
        </HomeLink>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <LoginLink className="whitespace-nowrap" />
          <SignupLink className="whitespace-nowrap max-sm:px-4">
            {landingCopy.startLabel}
          </SignupLink>
        </div>
      </div>
    </header>
  );
}
