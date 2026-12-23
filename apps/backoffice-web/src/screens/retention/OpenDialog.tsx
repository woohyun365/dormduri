import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';
import { OPEN_AFTER_END, targetSummary, type DisclosureRequest } from './disclosure-request';

/** The last step before the one opening: an approval opens once, so the officer confirms it first. */
export function OpenDialog({
  request,
  pending,
  sessionOver,
  failure,
  onOpen,
  onClose,
}: {
  readonly request: DisclosureRequest;
  readonly pending: boolean;
  /** The shell says that the session ended: nothing opens until the page is read again. */
  readonly sessionOver: boolean;
  readonly failure: ResultMessage | null;
  readonly onOpen: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Overlay
      id="retention-open"
      variant="confirm"
      title="보존 정보 열기"
      description="한 번만 열 수 있습니다. 새로고침하거나 이 화면을 벗어나면 다시 볼 수 없습니다."
      onClose={onClose}
      busy={pending}
      footer={
        <Button tone="danger-solid" disabled={pending || sessionOver} onClick={onOpen}>
          {pending ? '여는 중' : '열기'}
        </Button>
      }
    >
      <p className="text-body text-fg-description">
        대상: {targetSummary(request)}. 열람은 감사 기록에 남고, 열기 전에 passkey로 다시
        확인합니다.
      </p>
      {sessionOver ? (
        <Notice tone="warning" role="status">
          {OPEN_AFTER_END}
        </Notice>
      ) : failure ? (
        <Notice tone={failure.tone} role={failure.role}>
          {failure.text}
        </Notice>
      ) : null}
    </Overlay>
  );
}
