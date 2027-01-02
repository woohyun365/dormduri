'use client';

import { ChevronLeft } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { registrationCopy, type QuestionWords } from '../model/copy';
import type { ArrivalSide } from '../model/registration';

export type StepBack = { readonly label: string; readonly onClick: () => void };

// One screen of the registration: the arrow back, how far the member is, and for a question that may stay without an answer
// the way past it; then the title with what stands under it. The line of how far is for the eye, and a screen reader hears
// it in words. The bar stays at the top of a long screen. A screen the member arrives at comes in from the side it lies on.
export function StepScreen({
  title,
  titleRef,
  titleId,
  kicker,
  place,
  back,
  onSkip,
  from,
  children,
}: {
  title: QuestionWords | string;
  /** Takes the focus of a member who arrives at the screen; the title stays out of the Tab order. */
  titleRef?: Ref<HTMLHeadingElement>;
  titleId?: string;
  /** What a run of questions is about, over the title. */
  kicker?: string;
  /** How far the member is, or that every question is behind them. */
  place?: { readonly at: number; readonly of: number } | 'past';
  back?: StepBack;
  onSkip?: () => void;
  from: ArrivalSide;
  children: ReactNode;
}) {
  return (
    <>
      <header className="step-bar bg-layer-shell lg:pt-5">
        <div className="relative mx-auto flex h-14 w-full max-w-140 items-center justify-center">
          {back ? (
            <button
              type="button"
              aria-label={back.label}
              onClick={back.onClick}
              className="absolute left-2 flex size-target-primary items-center justify-center rounded-control text-fg-muted focus-visible:focus-ring"
            >
              <ChevronLeft aria-hidden="true" className="size-6" />
            </button>
          ) : null}
          {place ? (
            <>
              {place === 'past' ? null : (
                <p className="sr-only">{registrationCopy.place(place.at, place.of)}</p>
              )}
              <div
                aria-hidden="true"
                className="h-1 w-full max-w-57.5 overflow-hidden rounded-full bg-brand-solid/18 max-md:mx-20 forced-colors:border"
              >
                <div
                  className="h-full rounded-full bg-brand-solid forced-colors:border-t-4"
                  style={{
                    width: place === 'past' ? '100%' : `${(place.at / (place.of + 1)) * 100}%`,
                  }}
                />
              </div>
            </>
          ) : null}
          {onSkip ? (
            <button
              type="button"
              onClick={onSkip}
              className="absolute right-1.5 flex min-h-target-primary items-center rounded-control px-2 text-label font-semibold text-fg-quiet focus-visible:focus-ring"
            >
              {registrationCopy.skip}
            </button>
          ) : null}
        </div>
      </header>
      <main
        className={`mx-auto flex w-full max-w-130 flex-1 flex-col px-gutter pt-2 lg:pt-7 ${from === 'next' ? 'question-next' : from === 'back' ? 'question-back' : ''}`}
      >
        {kicker ? <p className="mb-1 text-body-sm font-semibold text-fg-brand">{kicker}</p> : null}
        <h1
          ref={titleRef}
          id={titleId}
          tabIndex={titleRef ? -1 : undefined}
          className="text-title-1 font-extrabold tracking-tight text-balance focus:outline-none"
        >
          {typeof title === 'string' ? (
            title
          ) : (
            <>
              {title[0]} <br className="lg:hidden" />
              {title[1]}
            </>
          )}
        </h1>
        {children}
      </main>
    </>
  );
}

/**
 * The way on, at the foot of a phone's screen and right under what it acts on in a wide window. It stands in the page and
 * never over it, clear of the phone's home indicator.
 */
export function StepFoot({ children }: { children?: ReactNode }) {
  return (
    <div data-notice-over="" className="mt-auto pb-safe-area lg:mt-0">
      <div className="flex flex-col gap-1.5 pt-5 pb-6 lg:pt-7">{children}</div>
    </div>
  );
}
