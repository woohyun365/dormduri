'use client';

import type { AuthSessionDevice } from '@repo/account-contract';
import { Monitor, Smartphone } from 'lucide-react';
import { useRef, type Ref } from 'react';
import { quietButton, tallQuietButton } from '@/screens/ui/controls';
import { Bar, LoadAnnouncement, LoadFailure, Skeleton, Spot } from '@/screens/ui/feedback';
import { Callout, FormMessage, type AuthPalette } from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { TitleFocus, useFocusPageTitle } from '@/screens/ui/frame';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { QuestionDialog } from '@/screens/ui/overlay';
import { countOtherDevices, formatLastUsed, orderDevices, type DeviceList } from '../model/devices';
import { devicesCopy } from '../model/devicesCopy';
import { AccountFrame } from './AccountFrame';

const row = 'flex min-h-19 items-center gap-4';

/** What the last logout left to say over the list: it ended nothing, or it failed. One that ended is told over the page. */
export type DevicesNotice = { readonly kind: 'none' | 'gone' | 'failed' | 'network' };

/** Ending every other device: no question open, the question asked, or the logout running. */
export type OthersQuestion = 'closed' | 'asking' | 'ending';

export type DevicesScreenProps = {
  list: DeviceList;
  /** The time the last-use dates are read against (the year is left out within this year). */
  now: Date;
  /** The device whose logout waits for the member's answer. */
  confirming: string | null;
  /** The device whose logout runs. */
  ending: string | null;
  /** Where ending every other device at once stands. */
  othersQuestion: OthersQuestion;
  notice: DevicesNotice | null;
  focus: FocusRequest<'notice' | 'title'> | null;
  onAsk: (id: string) => void;
  onCancel: () => void;
  onConfirm: (id: string) => void;
  onRetry: () => void;
  onAskOthers: () => void;
  onConfirmOthers: () => void;
  /** The unread notifications the bar's bell shows. */
  unreadCount?: number;
  palette?: AuthPalette;
};

// The devices signed in: this device first with its mark, then the others by their latest use, each with its kind as an icon
// and its last use in Korean time; a screen reader hears what the icon and the time say. Another device's login ends from its
// own row after a question in a window (cancel, or log out in danger red: the other device has to log in again); this device ends by logging out, so
// it has no button. Under the list, while another device is listed, every other device ends at once after the same kind of
// question naming how many. That it ended is told over the page (done/DoneWatch.tsx), and what else the last logout came to
// stands over the list. Without the list the screen stops at a way to read it again.
export function DevicesScreen({
  list,
  now,
  confirming,
  ending,
  othersQuestion,
  notice,
  focus,
  onAsk,
  onCancel,
  onConfirm,
  onRetry,
  onAskOthers,
  onConfirmOthers,
  unreadCount,
  palette = 'auto',
}: DevicesScreenProps) {
  const copy = devicesCopy;
  const noticeRef = useRef<HTMLDivElement>(null);
  useFocusRequest(focus?.target === 'notice' ? { id: focus.id, target: 'notice' } : null, {
    notice: noticeRef,
  });
  const asked =
    list.status === 'ready' ? list.devices.find(({ id }) => id === confirming) : undefined;

  return (
    <AccountFrame
      current="devices"
      title={copy.title}
      // On a phone the list comes first (Owner 2026-12-28); a screen reader hears the line there too.
      description={copy.description}
      descriptionShown="from-lg"
      unreadCount={unreadCount}
      palette={palette}
    >
      <TitleFocus request={focus?.target === 'title' ? focus.id : null} />
      <LoadAnnouncement
        status={list.status}
        words={{ loading: copy.loading.title, slow: copy.slow, done: copy.loaded }}
      />
      {list.status === 'ready' ? (
        <div className="flex flex-col gap-4">
          {notice ? <Notice notice={notice} focusRef={noticeRef} /> : null}
          <ul aria-label={copy.listName} className="flex flex-col">
            {orderDevices(list.devices).map((device) => (
              <DeviceRow
                key={device.id}
                device={device}
                now={now}
                busy={ending !== null || othersQuestion === 'ending'}
                onAsk={() => onAsk(device.id)}
              />
            ))}
          </ul>
          {countOtherDevices(list.devices) > 0 ? (
            <div className="border-t border-stroke-subtle pt-6">
              <button
                type="button"
                onClick={ending !== null ? undefined : onAskOthers}
                aria-disabled={ending !== null ? 'true' : undefined}
                className={`${tallQuietButton} w-full`}
              >
                {copy.logoutOthers}
              </button>
            </div>
          ) : null}
        </div>
      ) : list.status === 'loading' ? (
        <RowsSkeleton />
      ) : (
        <LoadFailed onRetry={onRetry} />
      )}
      {asked ? (
        <QuestionDialog
          title={copy.confirmTitle}
          description={copy.confirmBody(asked.deviceName)}
          cancel={copy.cancel}
          confirm={copy.logout}
          danger
          running={ending === asked.id ? copy.loggingOut(asked.deviceName) : null}
          onCancel={onCancel}
          onConfirm={() => onConfirm(asked.id)}
        />
      ) : null}
      {list.status === 'ready' && othersQuestion !== 'closed' ? (
        <QuestionDialog
          title={copy.othersConfirmTitle}
          description={copy.othersConfirmBody(countOtherDevices(list.devices))}
          cancel={copy.cancel}
          confirm={copy.othersConfirm}
          danger
          running={othersQuestion === 'ending' ? copy.loggingOutOthers : null}
          onCancel={onCancel}
          onConfirm={onConfirmOthers}
        />
      ) : null}
    </AccountFrame>
  );
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const focusTitle = useFocusPageTitle();
  return (
    <LoadFailure
      copy={devicesCopy.loadFailed}
      onRetry={() => {
        // The button goes away while the list loads; the title keeps the keyboard's place.
        focusTitle();
        onRetry();
      }}
    />
  );
}

function Notice({ notice, focusRef }: { notice: DevicesNotice; focusRef: Ref<HTMLDivElement> }) {
  const copy = devicesCopy;
  if (notice.kind === 'none' || notice.kind === 'gone') {
    return (
      <Callout
        tone="info"
        role="status"
        focusRef={focusRef}
        title={notice.kind === 'gone' ? copy.gone : copy.noOthers}
      />
    );
  }
  const failed = notice.kind === 'network' ? copy.logoutNetwork : copy.logoutFailed;
  return (
    <FormMessage focusRef={focusRef} detail={failed.detail}>
      {failed.title}
    </FormMessage>
  );
}

/** Two devices' places while the list is read. */
function RowsSkeleton() {
  return (
    <Skeleton className="flex flex-col">
      {['w-36', 'w-28'].map((name) => (
        <div key={name} className={row}>
          <Spot className="size-6" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="text-body">
              <Bar className={name} />
            </p>
            <p className="text-body-sm">
              <Bar className="w-32" />
            </p>
          </div>
        </div>
      ))}
    </Skeleton>
  );
}

// One device. While a logout runs, the row's button takes no press.
function DeviceRow({
  device,
  now,
  busy,
  onAsk,
}: {
  device: AuthSessionDevice;
  now: Date;
  busy: boolean;
  onAsk: () => void;
}) {
  const copy = devicesCopy;
  const Icon = device.clientKind === 'WEB' ? Monitor : Smartphone;

  return (
    <li>
      <div className={row}>
        <Icon aria-hidden="true" strokeWidth={1.8} className="size-6 shrink-0 text-fg-muted" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="flex flex-wrap items-baseline gap-x-2 text-body font-semibold break-keep">
            {device.deviceName}
            {device.current ? (
              <span className="text-body-sm text-fg-brand">{copy.current}</span>
            ) : null}
          </p>
          <p className="text-body-sm text-fg-quiet">
            <span className="sr-only">
              {copy.kind[device.clientKind]} · {copy.lastUsed('')}
            </span>
            {formatLastUsed(device.lastUsedAt, now)}
          </p>
        </div>
        {device.current ? null : (
          <button
            type="button"
            onClick={busy ? undefined : onAsk}
            aria-disabled={busy ? 'true' : undefined}
            className={`${quietButton} -mr-3 shrink-0 text-fg-muted aria-disabled:text-fg-muted`}
          >
            {copy.logout} <span className="sr-only">({device.deviceName})</span>
          </button>
        )}
      </div>
    </li>
  );
}
