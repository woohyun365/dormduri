import type { AuthPalette } from '@/screens/ui/form';
import { primaryButton } from '@/screens/ui/controls';
import { FormColumn } from '@/screens/ui/frame';
import { sessionRecoveryCopy } from '../model/frameCopy';
import { AuthSplitFrame } from './AuthSplitFrame';

// The login state could not be confirmed on a service or account page (VL-14, the service's part; C-explore
// gate, frame H). The member keeps the session: '다시 확인' asks the controller to check it again, and the
// screen offers no logout (the controller's check decides where the member goes next).
export function SessionRecoveryScreen({
  onRetry,
  palette = 'auto',
}: {
  onRetry: () => void;
  palette?: AuthPalette;
}) {
  return (
    <AuthSplitFrame palette={palette}>
      <FormColumn title={sessionRecoveryCopy.title} description={sessionRecoveryCopy.description}>
        <button type="button" className={primaryButton} onClick={onRetry}>
          {sessionRecoveryCopy.retry}
        </button>
      </FormColumn>
    </AuthSplitFrame>
  );
}
