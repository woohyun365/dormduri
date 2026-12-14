import { CircleAlert } from 'lucide-react';

// The error under a field that is not a text input (the choices, the drawn select), in FormField's look: an icon and
// words in the danger color. The caller ties it to the field by `id`.
export function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-body-sm text-fg-danger">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {children}
    </p>
  );
}
