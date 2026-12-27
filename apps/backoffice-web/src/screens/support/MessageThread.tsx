import { Card } from '@/ui/Card';
import { formatKstDetail } from '@/ui/format';
import { SUPPORT_SENDER_LABELS } from '@/ui/labels';
import { StatusBadge } from '@/ui/status';
import { TimeText } from '@/ui/text';
import type { TicketMessage } from './ticket-view';

export const messageElementId = (messageId: string) => `message-${messageId}`;

function senderName({ senderType, operatorDisplayName }: TicketMessage, member: string): string {
  const kind = senderType === 'USER' ? member : SUPPORT_SENDER_LABELS[senderType];
  return operatorDisplayName === null ? kind : `${kind} ${operatorDisplayName}`;
}

/**
 * What the member and the operators wrote, the oldest first. The appeal's screen shows every message in it; the
 * inquiry's shows the first one as the inquiry itself, and here only what came after.
 */
export function MessageThread({
  messages,
  title = '주고받은 글',
  memberName = SUPPORT_SENDER_LABELS.USER,
  fresh = [],
}: {
  readonly messages: readonly TicketMessage[];
  readonly title?: string;
  readonly memberName?: string;
  /** Ids of the messages that came while the screen was open: marked, and the first one can take focus. */
  readonly fresh?: readonly string[];
}) {
  return (
    <Card id="ticket-messages" title={title}>
      <ol className="flex flex-col gap-3">
        {messages.map((item) => (
          <li
            key={item.id}
            id={messageElementId(item.id)}
            tabIndex={fresh.includes(item.id) ? -1 : undefined}
            className={`flex flex-col gap-1.5 rounded-card border px-4 py-3 focus-ring ${
              fresh.includes(item.id) ? 'border-stroke-info' : 'border-stroke-subtle'
            } ${item.senderType === 'USER' ? '' : 'bg-layer-muted'}`}
          >
            <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-3">
                <span className="text-label font-semibold text-fg-label wrap-anywhere">
                  {senderName(item, memberName)}
                </span>
                {fresh.includes(item.id) ? <StatusBadge meaning="info">새 글</StatusBadge> : null}
              </span>
              <span className="text-caption text-fg-muted tabular-nums">
                <TimeText text={formatKstDetail(item.createdAt)} />
              </span>
            </p>
            <p className="text-body whitespace-pre-wrap text-fg-neutral wrap-anywhere">
              {item.body}
            </p>
          </li>
        ))}
      </ol>
    </Card>
  );
}
