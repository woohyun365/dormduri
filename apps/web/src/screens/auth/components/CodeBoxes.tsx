import type { Ref } from 'react';
import { FieldError } from '@/screens/ui/form/FieldError';
import { EMAIL_CODE_LENGTH } from '@/screens/ui/model/emailCode';

const places = Array.from({ length: EMAIL_CODE_LENGTH }, (_, at) => at);

// The code as one large box to a digit. One real field lies clear over the boxes, so paste, the phone's code suggestion
// and deleting work as in any field; the boxes only draw what it holds. The box of the last digit
// typed takes the focus color, the first one while there is none. While the code is wrong every line is in the danger color
// and as thin as ever, and the box to type in shows a text cursor instead, as the real field's own is not seen; the next
// digit typed takes that away (Owner 2026-12-29). While a code is checked the field is
// read-only and not off, so a phone keeps its keyboard for another try.
export function CodeBoxes({
  id,
  label,
  value,
  onChange,
  error,
  describedBy,
  readOnly,
  disabled,
  inputRef,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  describedBy?: string;
  readOnly: boolean;
  disabled: boolean;
  inputRef: Ref<HTMLInputElement>;
}) {
  const errorId = `${id}-error`;
  const current = Math.max(value.length - 1, 0);
  const currentBox = `${error ? '' : 'group-focus-within/code:border-stroke-focus'} forced-colors:group-focus-within/code:border-b-4`;
  return (
    <div className="flex flex-col gap-2">
      <div className="group/code relative">
        <div aria-hidden="true" className="grid grid-cols-6 gap-2.5">
          {places.map((at) => (
            <span
              key={at}
              className={`flex h-14.5 items-center justify-center border-b-2 text-title-1 font-bold tabular-nums md:h-16 ${disabled ? 'text-fg-muted' : 'text-fg-neutral'} ${error ? 'border-danger-stroke' : 'border-stroke-neutral'} ${at === current ? currentBox : ''}`}
            >
              {value[at] ?? ''}
              {error && at === current ? (
                <span
                  data-caret=""
                  className="hidden h-7 border-l-2 border-current group-focus-within/code:block"
                />
              ) : null}
            </span>
          ))}
        </div>
        <input
          ref={inputRef}
          id={id}
          aria-label={label}
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          readOnly={readOnly}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          // The field is entered from the button, past the title: it says where the code went until there is a reason to say.
          aria-describedby={error ? errorId : describedBy}
          className="absolute inset-0 size-full cursor-text text-title-2 opacity-0"
        />
      </div>
      {/* The field keeps the focus through a wrong code, so the reason is said when it comes. */}
      {error ? (
        <div role="alert">
          <FieldError id={errorId}>{error}</FieldError>
        </div>
      ) : null}
    </div>
  );
}
