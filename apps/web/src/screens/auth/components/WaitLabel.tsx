import { formatRemainingTime } from '../model/remainingTime';
import { requestCopy } from '../model/requestCopy';

// A button's name while it holds for a wait: the action and the time left, in seconds under a minute ('재전송 · 24초')
// and as a countdown above it ('재전송 · 4:32', which a screen reader hears in words). `named` says what the time is, for
// a button that tells it is held instead of its action ('가입 제한 중 · 남은 시간 42초', as the login's).
export function WaitLabel({
  label,
  seconds,
  named = false,
}: {
  label: string;
  seconds: number;
  named?: boolean;
}) {
  if (seconds <= 0) return label;
  const time = formatRemainingTime(seconds);
  return (
    <span>
      {label} · {named ? `${requestCopy.remaining} ` : ''}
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
