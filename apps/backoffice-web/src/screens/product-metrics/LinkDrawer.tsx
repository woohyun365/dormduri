import type { PromotionLink } from '@repo/product-metrics-contract';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';
import { qrCode, qrPath, saveQrImage } from './link-qr';
import { linkAddress } from './promotion-link-address';

/** On the page the card around the code is white as well, so two of its four empty modules are enough. */
const TRIM = 2;

/** A link to copy and its QR code to save. An operator who writes links can end it here. */
export function LinkDrawer({
  link,
  canEnd,
  message,
  onCopy,
  onSaveFailed,
  onEnd,
  onClose,
}: {
  readonly link: PromotionLink;
  readonly canEnd: boolean;
  readonly message: ResultMessage | null;
  readonly onCopy: () => void;
  readonly onSaveFailed: () => void;
  readonly onEnd: () => void;
  readonly onClose: () => void;
}) {
  const address = linkAddress(link);
  const code = qrCode(address);
  const side = code.size - 2 * TRIM;

  async function save() {
    if (!(await saveQrImage(code, `qr-${link.tags.campaign}`))) onSaveFailed();
  }

  return (
    <Overlay
      id="link"
      title={link.name}
      onClose={onClose}
      footer={
        canEnd && link.endedAt === null ? (
          <Button tone="danger" onClick={onEnd}>
            링크 끝내기
          </Button>
        ) : null
      }
    >
      {message ? (
        <Notice tone={message.tone} role={message.role}>
          {message.text}
        </Notice>
      ) : null}
      <section aria-labelledby="link-address" className="flex flex-col items-start gap-2">
        <h3 id="link-address" className="text-label font-semibold text-fg-label">
          링크
        </h3>
        <p className="w-full rounded-control border border-stroke-subtle bg-layer-muted px-3 py-2 text-body wrap-anywhere">
          {address}
        </p>
        <Button tone="secondary" size="sm" onClick={onCopy}>
          링크 복사
        </Button>
      </section>
      <section aria-labelledby="link-qr" className="flex flex-col items-start gap-2">
        <h3 id="link-qr" className="text-label font-semibold text-fg-label">
          QR
        </h3>
        <svg
          role="img"
          aria-label={`${link.name} 링크의 QR`}
          viewBox={`${TRIM} ${TRIM} ${side} ${side}`}
          shapeRendering="crispEdges"
          className="size-56 rounded-control border border-stroke-subtle bg-layer-default"
        >
          <path d={qrPath(code)} className="fill-fg-neutral" />
        </svg>
        <Button tone="secondary" size="sm" onClick={() => void save()}>
          그림 받기
        </Button>
      </section>
    </Overlay>
  );
}
