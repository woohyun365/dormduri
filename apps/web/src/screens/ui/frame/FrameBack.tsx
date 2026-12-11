import { ChevronLeft } from 'lucide-react';
import { BackButton } from '../controls';
import { frameCopy } from '../model/frameCopy';

// The account screens' way back on a narrow screen, where the account menu is the page before: the shared
// back control with an arrow, its edge on the column's edge.
export function FrameBack() {
  return (
    <BackButton
      label={frameCopy.back}
      className="-ml-3 gap-1 justify-self-start"
      leading={<ChevronLeft aria-hidden="true" className="size-4" />}
    />
  );
}
