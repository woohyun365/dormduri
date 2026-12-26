'use client';

import type { AuthSessionDevice } from '@repo/account-contract';
import { Monitor, Smartphone } from 'lucide-react';
import { useEffect, useRef, type Ref } from 'react';
import { dangerButton, primaryButton, secondaryButton } from '@/screens/ui/controls';
import { Bar, LoadAnnouncement, Skeleton, Spot } from '@/screens/ui/feedback';
import { Callout, FormMessage, type AuthPalette } from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { FormColumn, formStack } from '@/screens/ui/frame';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { countOtherDevices, formatLastUsed, orderDevices, type DeviceList } from '../model/devices';
import { devicesCopy } from '../model/devicesCopy';
import { AccountFrame } from './AccountFrame';
import { AccountMenu } from './AccountMenu';

const card = 'rounded-control border border-stroke-subtle bg-layer-default p-4';
const cardTop = 'flex items-center gap-3';
const cardIcon =
  'flex size-10 shrink-0 items-center justify-center rounded-control bg-layer-floating text-fg-muted';

/** What the last logout from another device, or from every other device, left to say, over the list. */
export type DevicesNotice =
  | { readonly kind: 'ended'; readonly device: string }
  | { readonly kind: 'ended-others'; readonly count: number }
  | { readonly kind: 'gone' }
  | { readonly kind: 'failed' | 'network' };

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
  focus: FocusRequest<'notice'> | null;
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

// The devices signed in (frame K): this device first with its mark, then the others by their latest use, each
// with its kind and last use in Korean time. Another device's login ends from its own row after a question in the row
// (cancel, or log out in danger red: the other device has to log in again); this device ends by logging out, so it
// has no button. Under the list, while another device is listed, every other device ends at once after the same kind of
// question naming how many. The last logout's result stands over the list. Without the list the screen stops at
// a way to read it again.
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
  const titleRef = useRef<HTMLHeadingElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  useFocusRequest(focus, { notice: noticeRef });

  return (
    <AccountFrame
      palette={palette}
      back
      menu={<AccountMenu current="devices" />}
      unreadCount={unreadCount}
    >
      <FormColumn titleRef={titleRef} title={copy.title} description={copy.description}>
        <LoadAnnouncement
          status={list.status}
          words={{ loading: copy.loading.title, slow: copy.slow, done: copy.loaded }}
        />
        {list.status === 'ready' ? (
          <div className={formStack}>
            {notice ? <Notice notice={notice} focusRef={noticeRef} /> : null}
            <ul aria-label={copy.listName} className="flex flex-col gap-3">
              {orderDevices(list.devices).map((device) => (
                <DeviceRow
                  key={device.id}
                  device={device}
                  now={now}
                  confirming={confirming === device.id}
                  ending={ending === device.id}
                  busy={othersQuestion === 'ending'}
                  onAsk={() => onAsk(device.id)}
                  onCancel={onCancel}
                  onConfirm={() => onConfirm(device.id)}
                />
              ))}
            </ul>
            {countOtherDevices(list.devices) > 0 ? (
              <OthersLogout
                count={countOtherDevices(list.devices)}
                question={othersQuestion}
                busy={ending !== null}
                onAsk={onAskOthers}
                onCancel={onCancel}
                onConfirm={onConfirmOthers}
              />
            ) : null}
          </div>
        ) : list.status === 'loading' ? (
          <RowsSkeleton />
        ) : (
          <div className={formStack}>
            <FormMessage detail={copy.loadFailed.detail}>{copy.loadFailed.title}</FormMessage>
            <button
              type="button"
              onClick={() => {
                // The button goes away while the list loads; the title keeps the keyboard's place.
                titleRef.current?.focus();
                onRetry();
              }}
              className={primaryButton}
            >
              {copy.loadFailed.retry}
            </button>
          </div>
        )}
      </FormColumn>
    </AccountFrame>
  );
}

function Notice({ notice, focusRef }: { notice: DevicesNotice; focusRef: Ref<HTMLDivElement> }) {
  const copy = devicesCopy;
  if (notice.kind === 'ended') {
    return (
      <Callout
        tone="positive"
        role="status"
        focusRef={focusRef}
        title={copy.loggedOut(notice.device)}
      />
    );
  }
  if (notice.kind === 'ended-others') {
    return notice.count > 0 ? (
      <Callout
        tone="positive"
        role="status"
        focusRef={focusRef}
        title={copy.loggedOutOthers(notice.count)}
      />
    ) : (
      <Callout tone="info" role="status" focusRef={focusRef} title={copy.noOthers} />
    );
  }
  if (notice.kind === 'gone') {
    return <Callout tone="info" role="status" focusRef={focusRef} title={copy.gone} />;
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
    <Skeleton className="flex flex-col gap-3">
      {['w-36', 'w-28'].map((name) => (
        <div key={name} className={`${card} ${cardTop}`}>
          <Spot className="size-10" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="text-body">
              <Bar className={name} />
            </p>
            <p className="text-body-sm">
              <Bar className="w-44" />
            </p>
          </div>
        </div>
      ))}
    </Skeleton>
  );
}

// One device. The question opens in the row with the focus on 취소, and closing it brings the focus back to the row's
// button; while the logout runs its button takes no second press but keeps the focus. While every other device logs
// out, the row's button takes no press.
function DeviceRow({
  device,
  now,
  confirming,
  ending,
  busy,
  onAsk,
  onCancel,
  onConfirm,
}: {
  device: AuthSessionDevice;
  now: Date;
  confirming: boolean;
  ending: boolean;
  busy: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const copy = devicesCopy;
  const { askRef, cancelRef } = useQuestionFocus(confirming);
  const Icon = device.clientKind === 'WEB' ? Monitor : Smartphone;

  return (
    <li className={`${card} flex flex-col gap-3`}>
      <div className={cardTop}>
        <span aria-hidden="true" className={cardIcon}>
          <Icon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="flex flex-wrap items-center gap-2 text-body font-medium break-keep">
            {device.deviceName}
            {device.current ? (
              <span className="rounded-full bg-brand-weak px-2 text-label font-medium text-fg-brand">
                {copy.current}
              </span>
            ) : null}
          </p>
          <p className="text-body-sm text-fg-muted">
            {copy.kind[device.clientKind]} · {copy.lastUsed(formatLastUsed(device.lastUsedAt, now))}
          </p>
        </div>
        {device.current || confirming ? null : (
          <button
            type="button"
            ref={askRef}
            onClick={busy ? undefined : onAsk}
            aria-disabled={busy ? 'true' : undefined}
            className={secondaryButton}
          >
            {copy.logout} <span className="sr-only">({device.deviceName})</span>
          </button>
        )}
      </div>
      {confirming ? (
        <Question
          title={copy.confirmTitle}
          body={copy.confirmBody(device.deviceName)}
          confirm={copy.logout}
          running={ending ? copy.loggingOut(device.deviceName) : null}
          cancelRef={cancelRef}
          onCancel={onCancel}
          onConfirm={onConfirm}
          className="border-t border-stroke-subtle pt-3"
        />
      ) : null}
    </li>
  );
}

// Every other device at once. The question takes the button's place with the focus on 취소, and closing it brings the
// focus back to the button; while the logout runs neither of its buttons takes a press but the focus stays. While one
// device logs out, the button takes no press.
function OthersLogout({
  count,
  question,
  busy,
  onAsk,
  onCancel,
  onConfirm,
}: {
  count: number;
  question: OthersQuestion;
  busy: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const copy = devicesCopy;
  const open = question !== 'closed';
  const { askRef, cancelRef } = useQuestionFocus(open);

  if (!open) {
    return (
      <button
        type="button"
        ref={askRef}
        onClick={busy ? undefined : onAsk}
        aria-disabled={busy ? 'true' : undefined}
        className={`${secondaryButton} w-full`}
      >
        {copy.logoutOthers}
      </button>
    );
  }
  return (
    <Question
      title={copy.othersConfirmTitle}
      body={copy.othersConfirmBody(count)}
      confirm={copy.othersConfirm}
      running={question === 'ending' ? copy.loggingOutOthers : null}
      cancelRef={cancelRef}
      onCancel={onCancel}
      onConfirm={onConfirm}
      className="rounded-control border border-stroke-subtle bg-layer-default p-4"
    />
  );
}

// A logout question: what ends and for whom, 취소, and the logout in danger red. While the logout runs (`running` says
// what runs, for a screen reader) neither button takes a press but the focus stays.
function Question({
  title,
  body,
  confirm,
  running,
  cancelRef,
  onCancel,
  onConfirm,
  className,
}: {
  title: string;
  body: string;
  confirm: string;
  running: string | null;
  cancelRef: Ref<HTMLButtonElement>;
  onCancel: () => void;
  onConfirm: () => void;
  className: string;
}) {
  const locked = running !== null;
  return (
    <div
      role="group"
      aria-label={title}
      className={`flex flex-col gap-3 text-body-sm ${className}`}
    >
      <div className="flex flex-col gap-1">
        <p className="font-medium">{title}</p>
        <p className="text-fg-muted break-keep">{body}</p>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          ref={cancelRef}
          onClick={locked ? undefined : onCancel}
          aria-disabled={locked ? 'true' : undefined}
          className={`${secondaryButton} flex-1`}
        >
          {devicesCopy.cancel}
        </button>
        <button
          type="button"
          onClick={locked ? undefined : onConfirm}
          aria-disabled={locked ? 'true' : undefined}
          className={`${dangerButton} flex-1`}
        >
          {confirm}
        </button>
      </div>
      <p role="status" className="sr-only">
        {running ?? ''}
      </p>
    </div>
  );
}

// Opening a question puts the focus on its 취소; closing it brings the focus back to the button that opened it, unless
// the focus already went on (another question opened in the same answer took it), so closing one question never pulls
// the focus away from the next.
function useQuestionFocus(open: boolean) {
  const askRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) cancelRef.current?.focus();
    if (!open && wasOpen.current && focusWasLost()) askRef.current?.focus();
    wasOpen.current = open;
  }, [open]);
  return { askRef, cancelRef };
}

// The focused control left the page with the question that held it.
function focusWasLost() {
  const active = document.activeElement;
  return active === null || active === document.body;
}
