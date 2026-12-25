import { Card } from '@/ui/Card';
import { formatKstDetail } from '@/ui/format';
import { SUPPORT_SENDER_LABELS } from '@/ui/labels';
import { TimeText } from '@/ui/text';
import type { TicketMessage } from './ticket-view';

function senderName({ senderType, operatorDisplayName }: TicketMessage): string {
  const kind = SUPPORT_SENDER_LABELS[senderType];
  return operatorDisplayName === null ? kind : `${kind} ${operatorDisplayName}`;
}

/** What the member and the operators wrote, the oldest first. An appeal is an inquiry too, so both screens show it alike. */
export function MessageThread({ messages }: { readonly messages: readonly TicketMessage[] }) {
  return (
    <Card id="ticket-messages" title="주고받은 글">
      <ol className="flex flex-col gap-3">
        {messages.map((item) => (
          <li
            key={item.id}
            className={`flex flex-col gap-1.5 rounded-card border border-stroke-subtle px-4 py-3 ${
              item.senderType === 'USER' ? '' : 'bg-layer-muted'
            }`}
          >
            <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span className="text-label font-semibold text-fg-label wrap-anywhere">
                {senderName(item)}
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
