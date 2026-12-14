import { Callout, type AuthPalette } from '@/screens/ui/form';
import { primaryButton } from '@/screens/ui/controls';
import { FormColumn, formStack } from '@/screens/ui/frame';
import { sessionRecoveryCopy } from '../model/frameCopy';
import { AuthSplitFrame } from './AuthSplitFrame';

/** `running` while '다시 확인' checks again, `failed-again` when that check failed too. */
export type SessionCheckState = 'idle' | 'running' | 'failed-again';

// The login state could not be confirmed on a service or account page (frame H). The member keeps the session:
// '다시 확인' asks the controller to check it again, and the screen offers no logout (the controller's check decides
// where the member goes next). While the check runs the button says so and takes no second press but keeps the
// focus; a check that fails again says so above the button, since the screen otherwise looks the same as before.
export function SessionRecoveryScreen({
  check = 'idle',
  onRetry,
  palette = 'auto',
}: {
  check?: SessionCheckState;
  onRetry: () => void;
  palette?: AuthPalette;
}) {
  const running = check === 'running';
  return (
    <AuthSplitFrame palette={palette}>
      <FormColumn title={sessionRecoveryCopy.title} description={sessionRecoveryCopy.description}>
        <div className={formStack}>
          {check === 'failed-again' ? (
            <Callout tone="caution" role="alert" title={sessionRecoveryCopy.failedAgain} />
          ) : null}
          <button
            type="button"
            aria-disabled={running ? 'true' : undefined}
            className={primaryButton}
            onClick={running ? undefined : onRetry}
          >
            {running ? sessionRecoveryCopy.checking : sessionRecoveryCopy.retry}
          </button>
          <p role="status" className="sr-only">
            {running ? sessionRecoveryCopy.checkingStatus : ''}
          </p>
        </div>
      </FormColumn>
    </AuthSplitFrame>
  );
}
