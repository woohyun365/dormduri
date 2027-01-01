/**
 * How large a count is beside the largest of its list. A picture for the eye: the count is in words beside it. Its size is
 * an SVG attribute, which the content security policy allows where a style is refused.
 */
export function ShareBar({ value, most }: { readonly value: number; readonly most: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 1"
      preserveAspectRatio="none"
      className="block h-4 w-full"
    >
      <rect width="100" height="1" className="fill-tint-neutral" />
      <rect
        width={most > 0 ? Math.min(value / most, 1) * 100 : 0}
        height="1"
        className="fill-chart-member"
      />
    </svg>
  );
}
