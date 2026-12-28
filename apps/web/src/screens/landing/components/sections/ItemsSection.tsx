import { comparePairs } from '../../model/demoData';
import { landingSectionIds, luckStatement } from '../../model/landingCopy';
import { container, revealSection, targetSection } from '../sectionStyles';
import { StatementFields } from '../StatementFields';

// The fields the service compares, after the room: 나 and 상대 as two sheets of answers. On a wide screen the
// section holds the screen while the sheets come in from both sides and meet as the page scrolls
// (film-cards); on a phone they stand one under the other and the button brings them together. The line
// over them is for reading where there is room to read it; the pinned stage keeps it for screen readers.
export function ItemsSection() {
  return (
    <section
      id={landingSectionIds.items}
      data-film="items"
      data-film-at="0.36"
      tabIndex={-1}
      aria-labelledby="tabs-items-title"
      data-reveal-section=""
      className={`relative scroll-mt-16 film-cards:film-track-210 ${targetSection} ${revealSection}`}
    >
      <div
        data-film-stage=""
        className="flex flex-col justify-center overflow-hidden py-section film-cards:sticky film-cards:top-0 film-cards:h-svh film-cards:pt-16 film-cards:pb-0"
      >
        <div className={`${container} text-center film-cards:sr-only`}>
          <p className="mx-auto max-w-reading text-body-sm text-fg-muted break-keep">
            {luckStatement.body}
          </p>
        </div>
        <StatementFields pairs={comparePairs} titleId="tabs-items-title" />
      </div>
    </section>
  );
}
