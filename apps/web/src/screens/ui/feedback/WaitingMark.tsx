// The place of a list that may turn out empty, while it is read (fe.ds.loading-skeleton, Owner 2026-12-28): nothing at first,
// so neither the rows nor the word that there are none comes after a drawing of something else, and one small turning
// ring once the read takes a while. It stands where the empty state's picture will (`data-instead`, NothingHere.tsx). Screen readers hear LoadStatus instead.
// `data-skeleton` gives it the wait and the rest of the skeletons (styles/tokens/utilities.css, hooks/skeletonRest.ts).
export function WaitingMark() {
  return (
    <div aria-hidden="true" data-instead="" className="flex justify-center py-12">
      <span className="flex size-21 items-center justify-center">
        <span data-skeleton="ring" className="skeleton-ring size-6" />
      </span>
    </div>
  );
}
