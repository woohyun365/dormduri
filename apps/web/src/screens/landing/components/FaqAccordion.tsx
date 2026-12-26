export type FaqItem = { readonly id: string; readonly question: string; readonly answer: string };

// Questions that open in place (details/summary), so they work without script.
export function FaqAccordion({
  items,
  className = '',
}: {
  items: readonly FaqItem[];
  className?: string;
}) {
  return (
    <div className={`flex flex-col ${className}`}>
      {items.map((item) => (
        <details key={item.id} className="group/faq fold border-b border-stroke-subtle">
          <summary className="flex min-h-target-primary cursor-pointer list-none items-center justify-between gap-4 py-3 text-body font-medium break-keep focus-visible:focus-ring">
            {item.question}
            <span aria-hidden="true" className="fold-mark text-title-3 group-open/faq:rotate-45">
              +
            </span>
          </summary>
          <p className="pb-4 text-body-sm whitespace-pre-line text-fg-muted break-keep">
            {item.answer}
          </p>
        </details>
      ))}
    </div>
  );
}
