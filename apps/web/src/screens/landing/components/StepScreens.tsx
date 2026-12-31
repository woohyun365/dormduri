import { exampleScreens, type ExamplePhoneId } from '../model/exampleScreens';
import { PhoneScreen } from './ExampleScreen';

// The right side of the three steps: two phone screens per step. The service lays out for the
// phone's width on wide screens too, so every screen here is a phone's.
export function StepScreens({ screens }: { screens: readonly ExamplePhoneId[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-6 film:flex film:justify-center film:lg:gap-7">
      {screens.map((id) => (
        <figure key={id} className="flex flex-col items-center gap-3 film-step-part film-phone">
          <div className="w-full max-w-64 phone-frame">
            <PhoneScreen id={id} />
          </div>
          <figcaption className="text-center text-label text-fg-muted">
            {exampleScreens[id].caption}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
