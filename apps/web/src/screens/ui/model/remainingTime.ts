// The time left of a lock or a wait in the two forms a screen needs: the digits it shows ('4:32', like the
// countdown) and the words a screen reader says ('4분 32초'), since '4:32' read aloud is unclear.
export interface RemainingTime {
  visible: string;
  spoken: string;
}

export function formatRemainingTime(seconds: number): RemainingTime {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 0;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  const spoken = [minutes > 0 ? `${minutes}분` : '', rest > 0 || minutes === 0 ? `${rest}초` : '']
    .filter(Boolean)
    .join(' ');
  return { visible: `${minutes}:${String(rest).padStart(2, '0')}`, spoken };
}
