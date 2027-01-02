'use client';

import { useId, useState } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { ResultNote } from '@/screens/ui/form';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import { registeredCopy as copy, type TermNames } from '../model/copy';
import bear from './art/bear-sitting.webp';
import room from './art/room.webp';
import { footQuiet } from './looks';
import { StepFoot } from './StepScreen';

/** When others can find the member: on a day to come, as the service writes it ('1월 26일'), or already. */
export type FindingRoommates = { readonly from: string } | 'open';

// The end of the registration: nothing is shown to others yet, and the member picks whether it will be. Before the day
// roommates can be found it is put up on that day, and after it at once (Owner 2027-01-02).
export function RegisteredStep({
  term,
  dormitory,
  finding,
  onPublish,
  onLater,
}: {
  term: TermNames;
  /** '다산관 2인실' */
  dormitory: string;
  finding: FindingRoommates;
  /** Puts the profile up, now or on the day. The caller leaves the screen once it is done. */
  onPublish: () => Promise<'done' | 'failed' | 'network'>;
  onLater: () => void;
}) {
  const titleRef = useArrivalTitle(true);
  const resultId = useId();
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState<'failed' | 'network' | null>(null);
  const [first, second] = finding === 'open' ? copy.open(dormitory) : copy.before(finding.from);
  const publish = async () => {
    setRunning(true);
    setFailed(null);
    const result = await onPublish().catch(() => 'failed' as const);
    if (result === 'done') return;
    setRunning(false);
    setFailed(result);
  };
  return (
    <main className="mx-auto flex w-full max-w-130 flex-1 flex-col px-gutter pt-18.5 lg:pt-25">
      <div aria-hidden="true" className="relative mx-auto w-70 max-w-full depth-room">
        {/* It keeps its room before it is here, so the words do not move. */}
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn with the words under it (fe.ds.picture-with-words). */}
        <img
          src={room.src}
          width={room.width}
          height={room.height}
          alt=""
          decoding="sync"
          fetchPriority="high"
          className="w-full"
        />
        {/* eslint-disable-next-line @next/next/no-img-element -- the same. */}
        <img src={bear.src} alt="" decoding="sync" className="room-bear" />
      </div>
      {/* Over the shadow of the room, which reaches down to the words. */}
      <h1
        ref={titleRef}
        tabIndex={-1}
        className="relative mt-5 text-center text-title-1 font-extrabold tracking-tight text-balance focus:outline-none"
      >
        {copy.title(term)[0]} <br />
        {copy.title(term)[1]}
      </h1>
      <p className="mt-2 text-center text-body text-balance text-fg-quiet">
        {first} <br />
        {second}
      </p>
      <StepFoot>
        {failed ? (
          <div className="pb-2">
            <ResultNote
              id={resultId}
              tone="danger"
              title={copy[failed].title}
              detail={copy[failed].detail}
            />
          </div>
        ) : null}
        <button
          type="button"
          onClick={running ? undefined : () => void publish()}
          aria-disabled={running ? 'true' : undefined}
          aria-describedby={failed ? resultId : undefined}
          className={tallPrimaryButton}
        >
          {finding === 'open' ? copy.publishNow : copy.publishOn(finding.from)}
        </button>
        <button
          type="button"
          onClick={running ? undefined : onLater}
          aria-disabled={running ? 'true' : undefined}
          className={footQuiet}
        >
          {copy.later}
        </button>
        <p role="status" className="sr-only">
          {running ? copy.publishing : null}
        </p>
      </StepFoot>
    </main>
  );
}
