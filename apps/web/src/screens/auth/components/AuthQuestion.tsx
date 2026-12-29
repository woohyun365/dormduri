import type { Route } from 'next';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode, Ref } from 'react';
import { pageTitleText } from '@/screens/ui/frame';
import type { QuestionSide, QuestionTitle } from '../model/question';

/** Where the arrow over a question goes: back a question (`onClick`), or out of the flow (`href`). */
export type QuestionBack = { readonly label: string } & (
  { readonly onClick: () => void; readonly disabled?: boolean } | { readonly href: Route }
);

const arrow =
  'absolute top-2 left-2 flex size-target-primary items-center justify-center rounded-control text-fg-muted focus-visible:focus-ring lg:top-6.5 lg:left-6';

// One screen of a flow in frame H: the arrow back, the flow's bar, then one question as a large title with what answers it
// under it (Owner 2026-12-28). A question the member arrives at comes in from the side it lies on; the first one of a page
// stands.
export function AuthQuestion({
  title,
  titleRef,
  titleId,
  answered = false,
  sub,
  step,
  back,
  from,
  children,
}: {
  title: QuestionTitle;
  /** Takes the focus of a member who arrives at the question; the title stays out of the Tab order. */
  titleRef?: Ref<HTMLHeadingElement>;
  titleId?: string;
  /** The answer stands under the title as the screen's large words, so the title is the small line over it. */
  answered?: boolean;
  /** A line that belongs to the question (the address a code was asked for). */
  sub?: ReactNode;
  /** The flow's bar. */
  step?: ReactNode;
  back?: QuestionBack | null;
  /** The side the question comes in from. */
  from?: QuestionSide;
  children: ReactNode;
}) {
  const icon = <ChevronLeft aria-hidden="true" className="size-6" />;
  return (
    <>
      {!back ? null : 'href' in back ? (
        <Link href={back.href} aria-label={back.label} className={arrow}>
          {icon}
        </Link>
      ) : (
        <button
          type="button"
          aria-label={back.label}
          onClick={back.onClick}
          disabled={back.disabled}
          className={`${arrow} disabled:text-fg-placeholder`}
        >
          {icon}
        </button>
      )}
      {step ? (
        <div className="mt-3 w-full max-w-110 max-lg:airy:mt-4.5 lg:mt-6.5">{step}</div>
      ) : null}
      <main
        className={`flex w-full max-w-110 flex-col gap-3 pt-3.5 flex-1 airy:gap-6 max-md:airy:pt-6 md:flex-none md:pt-10 lg:flex-1 lg:justify-center lg:py-10 ${from === 'next' ? 'question-next' : from === 'back' ? 'question-back' : ''}`}
      >
        <div className="flex flex-col gap-2">
          <h1
            ref={titleRef}
            id={titleId}
            tabIndex={titleRef ? -1 : undefined}
            className={`${answered ? 'text-body font-medium text-fg-muted' : pageTitleText} text-balance focus:outline-none`}
          >
            {typeof title === 'string' ? (
              title
            ) : (
              <>
                {title[0]} <br />
                {title[1]}
              </>
            )}
          </h1>
          {sub ? <div className="text-body text-fg-muted">{sub}</div> : null}
        </div>
        {children}
      </main>
    </>
  );
}

/**
 * What answers a question, then the one way on. On a phone the answer takes the height the screen has left, so the way on
 * (`questionAction`) stands at its end over the legal links, in the page and never fixed (Owner 2026-12-29); from md it is
 * right under the answer.
 */
export const questionStack = 'flex flex-1 flex-col gap-3 airy:gap-5 md:flex-none';
export const questionAction = {
  className: 'mt-auto flex flex-col gap-4 md:mt-0',
  // The connection notice stands over it where the foot has no room (connection/useRoomUnderNotice.ts).
  'data-notice-over': '',
} as const;

/** The same on a screen that has the picture over it or no question: everything stands together. */
export const plainStack = 'flex flex-col gap-3 airy:gap-5';
