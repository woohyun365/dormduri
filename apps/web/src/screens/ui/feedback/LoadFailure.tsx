import { smallPrimaryButton } from '../controls/buttons';
import { FormMessage } from '../form';
import { NothingHere } from './NothingHere';

// A read that failed, with the way to read again (Owner 2026-12-29). Where nothing of the page's own part is there without
// it, a picture and the words stand in the middle; the menu beside the page does not count. Where something stands (a last
// value, the names of the rows), it is a box over that (`beside`).
export function LoadFailure({
  copy,
  beside = false,
  onRetry,
}: {
  copy: { readonly title: string; readonly detail: string; readonly retry: string };
  beside?: boolean;
  onRetry: () => void;
}) {
  const retry = (
    <button type="button" onClick={onRetry} className={smallPrimaryButton}>
      {copy.retry}
    </button>
  );
  if (!beside)
    return (
      <NothingHere
        picture="unplugged"
        large
        role="alert"
        title={copy.title}
        description={copy.detail}
        action={retry}
      />
    );
  return (
    <div className="flex flex-col items-start gap-4">
      <div className="w-full">
        <FormMessage detail={copy.detail}>{copy.title}</FormMessage>
      </div>
      {retry}
    </div>
  );
}
