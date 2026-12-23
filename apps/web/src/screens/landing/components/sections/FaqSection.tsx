import { landingCopy } from '../../model/landingCopy';
import { FaqAccordion, type FaqItem } from '../FaqAccordion';
import { container, revealSection, soft } from '../sectionStyles';

// The questions the operators publish for the landing, read by the `/` route from the service's FAQ, and the way to the
// help center for the rest. Without a question (none is published, or the read did not answer in time) there is no
// section.
export function FaqSection({ items }: { items: readonly FaqItem[] }) {
  if (items.length === 0) return null;
  return (
    <section
      id="faq"
      aria-labelledby="tabs-faq-title"
      data-reveal-section=""
      className={`scroll-mt-16 ${revealSection}`}
    >
      <div
        className={`${container} grid grid-cols-1 gap-6 py-section md:grid-cols-3 md:py-section-desktop`}
      >
        <h2 id="tabs-faq-title" className={`text-title-1 font-bold text-lift ${soft}`}>
          {landingCopy.faqTitle}
        </h2>
        <div className={`flex flex-col gap-4 md:col-span-2 ${soft}`}>
          <FaqAccordion items={items} />
          <a
            href="/support"
            className="inline-flex min-h-target-min items-center self-start text-body-sm underline underline-offset-4 focus-visible:focus-ring"
          >
            {landingCopy.faqMore}
          </a>
        </div>
      </div>
    </section>
  );
}
