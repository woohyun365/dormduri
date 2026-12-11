import type { ReactNode } from 'react';

// A screen's column inside the auth and account frames, the same order in every frame (C-explore r2~r15):
// the step of a flow, the title and its line, the screen's form or body, the links that belong to the form,
// then the way to another flow under a rule. The frame's main lays these out; the screen gives its own
// form (formStack) so the controller owns the submit.
export function FormColumn({
  title,
  description,
  step,
  children,
  secondary,
  invite,
}: {
  title: string;
  description?: string;
  /** The flow's step bar (signup). */
  step?: ReactNode;
  /** The form, or the body of a screen with no form. */
  children: ReactNode;
  /** Links that belong to this form (find password, help). */
  secondary?: ReactNode;
  /** The way to another flow (signup from login), under a rule. */
  invite?: ReactNode;
}) {
  return (
    <>
      {step}
      <div className="flex flex-col gap-1.5">
        <h1 className="text-title-2 font-bold">{title}</h1>
        {description ? <p className="text-body text-fg-muted">{description}</p> : null}
      </div>
      {children}
      {secondary}
      {invite ? (
        <div className="border-t border-stroke-subtle pt-6 text-body-sm">{invite}</div>
      ) : null}
    </>
  );
}

/** The form of a screen: fields and messages, then the primary action. */
export const formStack = 'flex flex-col gap-5';
