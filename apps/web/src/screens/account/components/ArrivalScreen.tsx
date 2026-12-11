import { secondaryButton } from '@/screens/ui/controls';
import { FormMessage, type AuthPalette } from '@/screens/ui/form';
import { FormColumn } from '@/screens/ui/frame';
import { arrivalCopy } from '../model/arrivalCopy';
import { AccountFrame } from './AccountFrame';

export type LogoutState = 'idle' | 'pending' | 'failed';

// Where a member lands after logging in until the Main screens open (plan D-AS4): frame K with the plain fact
// that matching is being prepared and the way to log out. Logging out is the only action, so it is a calm
// secondary button rather than the brand fill. A logout that could not reach the service says so and keeps the
// button for another try.
export function ArrivalScreen({
  logout,
  onLogout,
  palette,
}: {
  logout: LogoutState;
  onLogout: () => void;
  palette?: AuthPalette;
}) {
  const pending = logout === 'pending';
  return (
    <AccountFrame palette={palette}>
      <FormColumn title={arrivalCopy.title} description={arrivalCopy.description}>
        <div className="flex flex-col gap-5">
          {logout === 'failed' ? <FormMessage>{arrivalCopy.logoutFailed}</FormMessage> : null}
          <button
            type="button"
            onClick={onLogout}
            disabled={pending}
            aria-busy={pending ? 'true' : undefined}
            className={`${secondaryButton} w-full`}
          >
            {arrivalCopy.logout}
          </button>
          <p role="status" className="sr-only">
            {pending ? arrivalCopy.loggingOut : ''}
          </p>
        </div>
      </FormColumn>
    </AccountFrame>
  );
}
