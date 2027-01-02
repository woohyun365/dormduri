'use client';

import { Check } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { BearFace } from '@/screens/ui/bear';
import { tallPrimaryButton, tallQuietButton } from '@/screens/ui/controls';
import { ResultNote } from '@/screens/ui/form';
import { bearLabels, bearNames, type BearName } from '@/screens/ui/model/bears';
import { ModalLayer, windowBox } from '@/screens/ui/overlay';
import { useScrollEdges } from '@/screens/ui/overlay/useScrollEdges';
import { bearCopy } from '../model/bearCopy';

/** `idle` until the member sends their choice; what saves it says the rest. */
export type BearChange = 'idle' | 'running' | 'failed';

// The window in which a member changes their bear (Owner 2027-01-02): the one they look at now, large, over the nine to
// choose from, and the two answers. It opens on the bear they have. The choices are radio buttons, so the arrow keys go
// through them and a screen reader hears each by its name; the large face only repeats the choice. On a low screen the faces
// scroll between the title and the answers, and on one with no room left for them the whole window does. Changing to the
// bear they have already sends nothing. While the change is sent the choices only stop answering: disabled, the one that
// sent it with Enter would lose the focus.
export function BearWindow({
  bear,
  change = 'idle',
  onKeep,
  onChange,
}: {
  bear: BearName;
  change?: BearChange;
  onKeep: () => void;
  onChange: (bear: BearName) => void;
}) {
  const id = useId();
  const [chosen, setChosen] = useState(bear);
  const currentRef = useRef<HTMLInputElement>(null);
  const facesRef = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(facesRef);
  const running = change === 'running';

  return (
    <ModalLayer
      labelledBy={`${id}-title`}
      onDismiss={running ? () => undefined : onKeep}
      dismissOnOutside
      initialFocusRef={currentRef}
      narrowEdge
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (running) return;
          if (chosen === bear) onKeep();
          else onChange(chosen);
        }}
        className={`${windowBox} max-h-full md:max-w-110 short:max-h-none short:shrink-0 cramped-low:max-h-none cramped-low:shrink-0`}
      >
        <h2
          id={`${id}-title`}
          className="question-title shrink-0 px-5 pt-6 pb-2 text-center text-title-3 font-bold wrap-anywhere md:pt-7"
        >
          {bearCopy.title}
        </h2>
        <div
          ref={facesRef}
          className={`min-h-0 overflow-y-auto overscroll-contain px-5 pt-2.5 pb-4.5 scroll-py-8 md:px-7 md:pt-3.5 md:pb-5.5 short:overflow-visible cramped-low:overflow-visible ${edges.above ? 'fade-above' : ''} ${edges.below ? 'fade-below' : ''}`}
        >
          <div className="flex flex-col gap-4.5 md:gap-5.5">
            <BearFace bear={chosen} className="mx-auto size-26 md:size-33" />
            <fieldset className="min-w-0">
              <legend className="sr-only">{bearCopy.title}</legend>
              <div className="bear-choices">
                {bearNames.map((name) => (
                  <label key={name} className="bear-choice">
                    <input
                      ref={name === bear ? currentRef : undefined}
                      type="radio"
                      name={`${id}-bear`}
                      value={name}
                      checked={chosen === name}
                      aria-disabled={running ? 'true' : undefined}
                      onChange={() => {
                        if (!running) setChosen(name);
                      }}
                      className="sr-only"
                    />
                    <BearFace bear={name} className="size-full" />
                    <span className="sr-only">{bearLabels[name]}</span>
                    {chosen === name ? (
                      <span aria-hidden="true" className="bear-choice-mark">
                        <Check strokeWidth={3.5} />
                      </span>
                    ) : null}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-4 px-5 pb-5 md:px-7 md:pb-6">
          {change === 'failed' ? <ResultNote tone="danger" {...bearCopy.failed} /> : null}
          <div className="answer-row">
            <button
              type="button"
              onClick={running ? undefined : onKeep}
              aria-disabled={running ? 'true' : undefined}
              className={tallQuietButton}
            >
              {bearCopy.keep}
            </button>
            <button
              type="submit"
              aria-disabled={running ? 'true' : undefined}
              className={tallPrimaryButton}
            >
              {bearCopy.change}
            </button>
          </div>
          <p role="status" className="sr-only">
            {running ? bearCopy.changing : ''}
          </p>
        </div>
      </form>
    </ModalLayer>
  );
}
