import { formatRemainingTime } from '../model/remainingTime';

// A button's name while it holds for a wait: the action and the time left, in seconds under a minute ('재전송 · 24초')
// and as a countdown above it ('재전송 · 4:32', which a screen reader hears in words).
export function WaitLabel({ label, seconds }: { label: string; seconds: number }) {
  if (seconds <= 0) return label;
  const time = formatRemainingTime(seconds);
  return (
    <span>
      {label} ·{' '}
      {seconds < 60 ? (
        <span className="tabular-nums">{time.spoken}</span>
      ) : (
        <>
          <span aria-hidden="true" className="tabular-nums">
            {time.visible}
          </span>
          <span className="sr-only">{time.spoken}</span>
        </>
      )}
    </span>
  );
}
