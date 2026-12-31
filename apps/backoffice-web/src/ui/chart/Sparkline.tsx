const HEIGHT = 32;
const INSET = 5;

/**
 * The course of a number under it, as wide as its card. A week without a number leaves a gap, and one number alone draws
 * nothing. A picture for the eye: the chart or the table of the same page has the values.
 */
export function Sparkline({ values }: { readonly values: readonly (number | null)[] }) {
  const known = values.filter((value) => value !== null);
  if (known.length < 2) return null;
  const top = Math.max(...known, 1);
  const x = (index: number) => `${(index / (values.length - 1)) * 100}%`;
  const y = (value: number) => HEIGHT - INSET - (value / top) * (HEIGHT - 2 * INSET);
  const last = values.findLastIndex((value) => value !== null);
  return (
    <div aria-hidden="true" className="px-1.5">
      <svg className="block h-8 w-full overflow-visible">
        {values.map((value, index) => {
          if (value === null) return null;
          // From the week before, or from itself: a line of no length is the dot of a week between two gaps.
          const before = values[index - 1] ?? null;
          return (
            <line
              key={index}
              x1={x(before === null ? index : index - 1)}
              y1={y(before ?? value)}
              x2={x(index)}
              y2={y(value)}
              strokeWidth={2}
              strokeLinecap="round"
              className="stroke-chart-compare"
            />
          );
        })}
        <circle
          cx={x(last)}
          cy={y(values[last]!)}
          r={4}
          strokeWidth={2}
          className="fill-chart-member stroke-layer-default"
        />
      </svg>
    </div>
  );
}
