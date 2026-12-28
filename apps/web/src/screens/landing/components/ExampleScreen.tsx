import Image, { type StaticImageData } from 'next/image';
import type { ReactNode } from 'react';
import {
  exampleCandidates,
  exampleComparison,
  examplePartner,
  examplePeople,
  exampleRequester,
  exampleScreenCopy,
  exampleScreens,
  type ExampleFace,
  type ExamplePhoneId,
} from '../model/exampleScreens';
import faceBox from './art/face-box.webp';
import faceHeadphones from './art/face-headphones.webp';
import facePajama from './art/face-pajama.webp';
import faceShelf from './art/face-shelf.webp';

// The service's screens, drawn: what a student sees after signing in, with invented people. This file is
// the one place to put real captures in once those screens are built: `phones` and `MainScreen` hold a
// screen each, and the frames around them (StepScreens, CommunityPost's ServiceWindow) stay.
//
// A screen is laid out for its own width (390 or 1120px) and screen-scale-* shrinks the whole of it with the
// box it is in. It is a picture: a screen reader gets its one sentence, and nothing in it can be pressed.

const faces: Record<ExampleFace, StaticImageData> = {
  pajama: facePajama,
  headphones: faceHeadphones,
  box: faceBox,
  shelf: faceShelf,
};

const faceSizes = { row: 'size-14', small: 'size-11', large: 'size-23' };

function Face({ face, size = 'row' }: { face: ExampleFace; size?: keyof typeof faceSizes }) {
  return (
    <Image src={faces[face]} alt="" sizes="6rem" className={`${faceSizes[size]} rounded-full`} />
  );
}

const copy = exampleScreenCopy;

function Pill({ quiet = false, children }: { quiet?: boolean; children: ReactNode }) {
  return (
    <span
      className={`flex min-h-14 flex-1 items-center justify-center rounded-sheet text-title-3 font-bold ${
        quiet ? 'bg-layer-basement text-fg-neutral' : 'bg-brand-solid text-fg-on-brand'
      }`}
    >
      {children}
    </span>
  );
}

function Title({ children }: { children: ReactNode }) {
  return <p className="px-6 pt-3 text-title-1 font-bold">{children}</p>;
}

function Candidates({ count }: { count: number }) {
  return (
    <>
      <Title>{copy.list.title}</Title>
      <p className="px-6 pb-2 text-body text-fg-muted">{copy.list.order}</p>
      {exampleCandidates.slice(0, count).map((person) => (
        <span key={person.name} className="flex items-center gap-4 px-6 py-4">
          <Face face={person.face} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-title-3 font-bold">{person.name}</span>
            <span className="text-body text-fg-muted">{person.line}</span>
            <span className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-placeholder-fill">
              <span className="rounded-full bg-brand-solid" style={{ width: `${person.fit}%` }} />
            </span>
          </span>
        </span>
      ))}
    </>
  );
}

const comparisonRow = 'grid grid-cols-10 items-center gap-2 px-6 text-body';

function Comparison() {
  return (
    <>
      <span className="flex flex-col items-center gap-1 pt-4 pb-5">
        <Face face={examplePartner.face} size="large" />
        <span className="mt-2 text-title-2 font-bold">{examplePartner.name}</span>
        <span className="text-body text-fg-muted">{copy.sameDorm}</span>
      </span>
      <span className={`${comparisonRow} pb-1 font-bold`}>
        <span className="col-span-3 col-start-4">{copy.mine}</span>
        <span className="col-span-3">{copy.theirs}</span>
      </span>
      {exampleComparison.map((row) => (
        <span key={row.id} className={`${comparisonRow} border-b border-stroke-subtle py-3`}>
          <span className="col-span-3 text-fg-muted">{row.name}</span>
          <span className="col-span-3">{row.mine}</span>
          <span className="col-span-3">{row.theirs}</span>
          <span
            className={`size-3 justify-self-end rounded-full border-2 ${
              row.fits ? 'border-brand-solid bg-brand-solid' : 'border-stroke-neutral'
            }`}
          />
        </span>
      ))}
    </>
  );
}

function StartChat() {
  return (
    <span className="mt-auto flex px-6 pb-8">
      <Pill>{copy.startChat}</Pill>
    </span>
  );
}

function Threads() {
  return (
    <>
      <Title>{copy.threads.title}</Title>
      {copy.threads.rows.map((row) => {
        const person = examplePeople[row.person];
        return person ? (
          <span key={person.name} className="flex items-center gap-4 px-6 py-4">
            <Face face={person.face} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-title-3 font-bold">{person.name}</span>
              <span className="text-body text-fg-muted">{row.last}</span>
            </span>
            <span className="text-body-sm text-fg-muted">{row.time}</span>
          </span>
        ) : null;
      })}
    </>
  );
}

function Room() {
  return (
    <>
      <span className="mb-3 flex items-center gap-3 border-b border-stroke-subtle px-6 pb-4">
        <Face face={examplePartner.face} size="small" />
        <span className="text-title-3 font-bold">{examplePartner.name}</span>
      </span>
      {copy.room.messages.map((message) => (
        <span
          key={message.text}
          className={`mx-6 my-1.5 max-w-68 rounded-sheet px-4 py-3 text-title-3 ${
            message.mine ? 'self-end bg-brand-weak' : 'self-start bg-layer-basement'
          }`}
        >
          {message.text}
        </span>
      ))}
      <span className="mx-5 mt-auto mb-8 flex min-h-12 items-center rounded-full border border-stroke-neutral px-5 text-body text-fg-muted">
        {copy.room.write}
      </span>
    </>
  );
}

function Request() {
  return (
    <>
      <span className="flex flex-col items-center gap-1 pt-4">
        <Face face={examplePartner.face} size="large" />
        <span className="mt-2 text-title-2 font-bold">{examplePartner.name}</span>
        <span className="text-body text-fg-muted">{copy.request.state}</span>
      </span>
      <span className="mt-auto flex flex-col gap-3 rounded-t-sheet px-6 pt-8 pb-8 depth-window">
        <span className="flex flex-col text-title-2 font-bold">
          <span>{copy.request.to}</span>
          <span>{copy.request.ask}</span>
        </span>
        <span className="pb-2 text-body text-fg-muted">{copy.request.note}</span>
        <Pill>{copy.request.send}</Pill>
        <Pill quiet>{copy.request.later}</Pill>
      </span>
    </>
  );
}

function Received() {
  return (
    <>
      <Title>{copy.received.title}</Title>
      <span className="mx-6 mt-5 flex flex-col items-center gap-1 rounded-sheet border border-stroke-subtle px-5 pt-7 pb-5">
        <Face face={exampleRequester.face} size="large" />
        <span className="mt-2 text-title-2 font-bold">{exampleRequester.name}</span>
        <span className="text-body text-fg-muted">{exampleRequester.line}</span>
        <span className="mt-5 flex w-full gap-3">
          <Pill quiet>{copy.received.decline}</Pill>
          <Pill>{copy.received.accept}</Pill>
        </span>
      </span>
      <span className="px-6 pt-6 text-center text-body text-fg-muted">{copy.received.note}</span>
    </>
  );
}

const phones: Record<ExamplePhoneId, () => ReactNode> = {
  list: () => <Candidates count={5} />,
  detail: () => (
    <>
      <Comparison />
      <StartChat />
    </>
  ),
  threads: () => <Threads />,
  room: () => <Room />,
  request: () => <Request />,
  received: () => <Received />,
};

const surface = 'break-keep bg-layer-default text-left text-fg-neutral';

/** One phone screen of the service, 390×844, as wide as its box. */
export function PhoneScreen({ id }: { id: ExamplePhoneId }) {
  return (
    <div
      role="img"
      aria-label={exampleScreens[id].label}
      data-palette="light"
      className="@container"
    >
      <div className={`flex aspect-390/844 flex-col overflow-hidden screen-scale-390 ${surface}`}>
        <span className="flex min-h-13 items-center px-7 text-body font-bold">{copy.clock}</span>
        {phones[id]()}
      </div>
    </div>
  );
}

/** The service's first screen in a browser window: its phone layout in a narrow window, two panes from md. */
export function MainScreen() {
  return (
    <div
      role="img"
      aria-label={exampleScreens.main.label}
      data-palette="light"
      className="@container"
    >
      <div
        className={`flex aspect-390/560 flex-col overflow-hidden pt-3 screen-scale-390 md:hidden ${surface}`}
      >
        <Candidates count={4} />
      </div>
      <div
        className={`hidden aspect-16/10 grid-cols-5 overflow-hidden screen-scale-1120 md:grid ${surface}`}
      >
        <div className="col-span-2 flex flex-col border-r border-stroke-subtle pt-6">
          <Candidates count={4} />
        </div>
        <div className="col-span-3 flex flex-col px-10 pt-6">
          <Comparison />
          <StartChat />
        </div>
      </div>
    </div>
  );
}
