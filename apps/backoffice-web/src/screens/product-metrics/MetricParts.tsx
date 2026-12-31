import type { ReactNode } from 'react';
import { Sparkline } from '@/ui/chart/Sparkline';
import { TD } from '@/ui/table';
import type { Tile } from './metric-tiles';

export const NUMBER_CELL = `${TD} text-right whitespace-nowrap tabular-nums`;

/** What a card says while it has nothing to draw. */
export function EmptyPlot({ children }: { readonly children: ReactNode }) {
  return (
    <p className="flex min-h-40 flex-1 items-center justify-center rounded-control bg-layer-muted px-4 text-center text-body text-fg-description">
      {children}
    </p>
  );
}

export function Tiles({ tiles }: { readonly tiles: readonly Tile[] }) {
  return (
    <ul className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      {tiles.map((tile) => (
        <li
          key={tile.label}
          className="flex min-w-0 flex-col gap-1 rounded-card border border-stroke-subtle bg-layer-default p-card"
        >
          <span className="text-label font-semibold text-fg-muted">{tile.label}</span>
          <span className="text-title-1 font-bold text-fg-neutral">{tile.value}</span>
          <span className="text-caption text-fg-description">{tile.note}</span>
          <Sparkline values={tile.trend} />
        </li>
      ))}
    </ul>
  );
}

/** One count of a list on a narrow screen: its name, the number and its bar under them. */
export function CountLine({
  name,
  value,
  children,
}: {
  readonly name: string;
  readonly value: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <p className="flex justify-between text-label text-fg-label">
        <span>{name}</span>
        <span className="tabular-nums">{value}</span>
      </p>
      {children}
    </div>
  );
}
