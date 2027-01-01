import {
  flowStepOrder,
  flowSteps,
  flowStepsLabel,
  landingSectionIds,
  stepScreens,
  type FlowStepId,
} from '../../model/landingCopy';
import { stepRest } from '../film/filmLook';
import { container, targetSection } from '../sectionStyles';
import { StepScreens } from '../StepScreens';

// Where the visitor is in the three-step flow: the order with the current step marked, shown as
// information only, not links (Owner 2026-10-28: a link put a #section in the address). Plain text, the
// current step in bold brand color: as chips the markers looked like the buttons above (Owner
// 2026-11-04, feedback 5).
function FlowSteps({ current }: { current: FlowStepId }) {
  return (
    <ol aria-label={flowStepsLabel} className="flex items-center gap-2 text-label text-fg-muted">
      {flowStepOrder.map((step, index) => {
        const on = step === current;
        return (
          <li key={step} className="flex items-center gap-2">
            {index > 0 ? <span aria-hidden="true">·</span> : null}
            <span
              aria-current={on ? 'step' : undefined}
              className={on ? 'font-bold text-fg-brand' : undefined}
            >
              <span className="tabular-nums">{String(index + 1).padStart(2, '0')}</span>{' '}
              {flowSteps[step].label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// One of the three steps (01 찾기 · 02 대화 · 03 매칭): its copy beside its two phone screens on wide screens,
// above them on phones. On the pinned stage the three lie on one another and take turns.
function Step({ step }: { step: FlowStepId }) {
  const id = landingSectionIds[step];
  const { title, body } = flowSteps[step];
  const index = flowStepOrder.indexOf(step);
  return (
    <section
      id={id}
      data-film-step={index === 0 ? 'here' : 'ahead'}
      data-film-at={stepRest(index).toFixed(3)}
      tabIndex={-1}
      aria-labelledby={`${id}-title`}
      className={`scroll-mt-16 film:pointer-events-none film:absolute film:inset-0 ${targetSection}`}
    >
      <div
        className={`${container} grid grid-cols-1 gap-8 py-section md:py-section-desktop lg:grid-cols-5 lg:gap-12 film:h-full film:gap-4 film:pt-20 film:pb-6 film:max-lg:flex film:max-lg:flex-col film:lg:content-center film:lg:items-center film:lg:gap-12`}
      >
        <div className="flex flex-col gap-4 film-step-part film-words film:max-lg:min-h-48 film:max-lg:gap-2 lg:col-span-2">
          <FlowSteps current={step} />
          <p className="text-display-3 font-bold text-fg-brand text-glow tabular-nums film:max-lg:hidden">
            {String(index + 1).padStart(2, '0')}
          </p>
          <h2
            id={`${id}-title`}
            className="text-title-1 font-bold break-keep text-lift md:text-display-3"
          >
            {title}
          </h2>
          <p className="text-body-sm text-balance whitespace-pre-line text-fg-muted break-keep">
            {body}
          </p>
        </div>
        <div className="film-step-part film-phones film:max-lg:grid film:max-lg:flex-1 film:max-lg:items-start film:max-md:pt-6 film:md:max-lg:items-center lg:col-span-3">
          <StepScreens screens={stepScreens[step]} />
        </div>
      </div>
    </section>
  );
}

// The three steps in one place: the stage holds the screen, the scroll goes out through the window of the
// room into the night sky and turns the steps over (film/filmLook.ts, stepLook), one step at a time wherever it
// stops. The server draws the first step alone. Reduced motion and short screens lay them one under another.
export function StepsSection() {
  return (
    <div data-film="steps" className="relative film:film-track-430">
      <div data-film-stage="" className="film:sticky film:top-0 film:h-svh film:overflow-hidden">
        {flowStepOrder.map((step) => (
          <Step key={step} step={step} />
        ))}
      </div>
    </div>
  );
}
