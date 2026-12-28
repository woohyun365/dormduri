import type { SupportTicketCategory } from '@repo/shared/support';
import Link from 'next/link';
import { Select } from '@/screens/ui/form';
import { faqCategoryPath } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { faqCopy, supportCategoryLabels, supportCopy } from '../model/supportCopy';

const ALL = 'ALL';
const nameOf = (topic: SupportTicketCategory | null) =>
  topic === null ? faqCopy.all : supportCategoryLabels[topic];

type Topics = {
  topics: readonly SupportTicketCategory[];
  /** The topic shown; none is all of them. */
  current: SupportTicketCategory | null;
};

// The topics of the questions, each an address of its own. From lg they are links in the page's left column with the one
// shown marked; under that they are one large word that opens the list (Owner 2026-12-28, as Toss' help center).
export function CategoryNav({ topics, current, onLeave }: Topics & { onLeave: () => void }) {
  return (
    <nav aria-label={supportCopy.categoriesName} className="hidden w-50 shrink-0 lg:block">
      <ul className="flex flex-col">
        {[null, ...topics].map((topic) => (
          <li key={topic ?? ALL}>
            <Link
              href={serviceRoute(faqCategoryPath(topic))}
              onClick={onLeave}
              aria-current={topic === current ? 'page' : undefined}
              className={`flex min-h-control items-center text-body focus-visible:focus-ring ${
                topic === current
                  ? 'font-bold text-fg-brand'
                  : 'font-medium text-fg-muted hover:text-fg-neutral'
              }`}
            >
              {nameOf(topic)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function CategorySelect({
  topics,
  current,
  onPick,
}: Topics & {
  /** The address of the topic picked. */
  onPick: (path: string) => void;
}) {
  return (
    <div className="md:max-w-72 lg:hidden">
      <Select
        look="title"
        label={supportCopy.categoriesName}
        labelHidden
        placeholder={faqCopy.all}
        sheetTitle={supportCopy.categoriesName}
        closeLabel={faqCopy.closeTopics}
        options={[null, ...topics].map((topic) => ({ value: topic ?? ALL, label: nameOf(topic) }))}
        value={current ?? ALL}
        onChange={(picked) => onPick(faqCategoryPath(picked === ALL ? null : picked))}
      />
    </div>
  );
}
