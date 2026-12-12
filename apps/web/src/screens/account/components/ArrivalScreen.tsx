import { secondaryButton } from '@/screens/ui/controls';
import { authRootProps, FormMessage, type AuthPalette } from '@/screens/ui/form';
import { moveInPicture, PictureCard, pictureCardPage } from '@/screens/ui/frame';
import { arrivalCopy } from '../model/arrivalCopy';
import { AccountBar } from './AccountFrame';

export type LogoutState = 'idle' | 'pending' | 'failed';

// Where a member lands after logging in until the Main screens open: the account bar, then in the
// middle the picture card, the move-in picture framed over the words that the service is being prepared and the
// way to log out (Owner 2026-12-12: "C 액자로 하고", the card following the OS color setting with the picture dark
// in both). Logging out is the only action and can be undone by logging in again, so it is a calm secondary
// button, as everywhere else in the service, rather than the brand fill or danger red (Owner 2026-12-12 asked about
// red words; red stays for leaving the service and ending another device's login). The button takes no second press
// while logging out but keeps the focus. A logout that failed says so and keeps the button for another try.
export function ArrivalScreen({
  logout,
  onLogout,
  palette = 'auto',
}: {
  logout: LogoutState;
  onLogout: () => void;
  palette?: AuthPalette;
}) {
  const pending = logout === 'pending';
  const { className, ...root } = authRootProps(palette);
  return (
    <div {...root} className={`${className} flex min-h-screen flex-col`}>
      <AccountBar />
      <main className={pictureCardPage}>
        <PictureCard picture={moveInPicture()}>
          <h1 className="text-title-1 font-bold text-balance break-keep">{arrivalCopy.title}</h1>
          <p className="text-body text-fg-muted break-keep">{arrivalCopy.description}</p>
          <div className="mt-3 flex w-full max-w-72 flex-col gap-3">
            {logout === 'failed' ? <FormMessage>{arrivalCopy.logoutFailed}</FormMessage> : null}
            <button
              type="button"
              onClick={pending ? undefined : onLogout}
              aria-disabled={pending ? 'true' : undefined}
              className={`${secondaryButton} w-full`}
            >
              {arrivalCopy.logout}
            </button>
          </div>
          <p role="status" className="sr-only">
            {pending ? arrivalCopy.loggingOut : ''}
          </p>
        </PictureCard>
      </main>
    </div>
  );
}
