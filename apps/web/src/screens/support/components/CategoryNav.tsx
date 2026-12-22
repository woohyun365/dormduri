import { supportTicketCategorySchema, type SupportTicketCategory } from '@repo/shared/support';
import Link from 'next/link';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { faqCopy, supportCategoryLabels, supportCopy } from '../model/supportCopy';

// The FAQ kinds as links to the FAQ page (Zendesk's categories). On the FAQ page the kind shown is marked as the
// current page and '전체' leads back to every kind; on the home there is no current kind.
export function CategoryNav({
  current,
  withAll = false,
}: {
  current?: SupportTicketCategory | null;
  withAll?: boolean;
}) {
  const kinds = supportTicketCategorySchema.options;
  const items: readonly (SupportTicketCategory | null)[] = withAll ? [null, ...kinds] : kinds;
  return (
    <nav aria-label={supportCopy.categoriesName}>
      <ul className="flex flex-wrap gap-2">
        {items.map((category) => {
          const here = withAll && (current ?? null) === category;
          const href =
            category === null ? servicePaths.faq : `${servicePaths.faq}?category=${category}`;
          return (
            <li key={category ?? 'all'}>
              <Link
                href={serviceRoute(href)}
                aria-current={here ? 'page' : undefined}
                className={`inline-flex min-h-target-min items-center rounded-full border px-3 py-1.5 text-body-sm focus-visible:focus-ring ${
                  here
                    ? 'border-brand-stroke bg-brand-weak font-medium text-fg-brand'
                    : 'border-stroke-subtle bg-layer-default'
                }`}
              >
                {category === null ? faqCopy.all : supportCategoryLabels[category]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
