import { GLOBAL_NOTICE_BANNER_LIMIT, type GlobalNoticePreview } from '@repo/shared/notices';
import { isSignedOutRefusal } from '@/screens/account';
import {
  bandNotices,
  toNoticeDetail,
  toNoticeRow,
  windowNotices,
  type NoticeRow,
  type WindowNotice,
} from '@/screens/notices';
import { noticesApi, type Banner } from '../api/noticesApi';
import {
  closedOnDevice,
  closeOnDevice,
  keepClosedOnDevice,
  setAsideForToday,
  setAsideToday,
} from './deviceMemory';

/** How long a member's band waits for the record of what they closed. */
const RECORD_WAIT_MS = 2_000;
/** How long the window waits for the texts of its notices. */
const TEXT_WAIT_MS = 2_000;
/** An answer can still hold a notice that just ended (its clock counts seconds): when and how often to ask again. */
const ENDED_RETRY_MS = 2_000;
const ENDED_RETRIES = 2;
/** The longest one timer can wait. */
const TIMER_LIMIT_MS = 2 ** 31 - 1;

/** What the pages draw: the band's notices, the most pressing first, and the open window's. */
export type ShownNotices = {
  readonly band: readonly NoticeRow[];
  readonly window: readonly WindowNotice[];
};
export const nothingShown: ShownNotices = { band: [], window: [] };

const none: ReadonlySet<string> = new Set();

const hasEnded = ({ expiresAt }: GlobalNoticePreview, clockGapMs: number) =>
  expiresAt !== null && Date.parse(expiresAt) <= Date.now() + clockGapMs;
const withoutEnded = ({ items, clockGapMs }: Banner): Banner => ({
  items: items.filter((notice) => !hasEnded(notice, clockGapMs)),
  clockGapMs,
});

// A window notice with its text. One that cannot be read keeps its summary; one that is over or taken down is none.
async function withText(row: NoticeRow, signal: AbortSignal): Promise<WindowNotice | null> {
  const answer = await noticesApi.notice(row.id, signal).catch(() => null);
  if (answer?.ok) return toNoticeDetail(answer.data.notice, new Date());
  return answer?.status === 404 ? null : { ...row, body: null };
}

// The last bundle, for the next layout to stand while it reads its own. It is public, so it may outlive a visitor. What a
// member closed is left out of it: a notice withdrawn a while ago is no longer in the member's record, so the next layout
// could not tell that they closed it.
let lastBanner: Banner | null = null;
// Whether a member's record has answered since this document loaded. The browser's back can bring a page the server drew
// before the login, which still says no one is logged in. A logout loads the page anew.
let memberIsHere = false;

/** For the tests, which share the module. */
export function forgetPageMemory() {
  lastBanner = null;
  memberIsHere = false;
}

// The notices one stay shows: the pages of a layout, or the arrival screen (`opensWindow`). It reads the bundle on every
// `visit` and once a notice in it ends, and leaves out what this visitor closed: for a member the service's record, read
// only while the bundle holds a notice not compared with it yet, for anyone else the device's memory. The Notices plan
// (D-NC2, D-NC3) owns the rules; README.md lists them.
export function createShownNotices({
  member,
  opensWindow = false,
  recordAllowed = true,
}: {
  member: boolean;
  opensWindow?: boolean;
  /** False until the page's own session check said signed in (`allowRecord`). */
  recordAllowed?: boolean;
}) {
  let isMember = member;
  let mayUseRecord = recordAllowed;
  let banner = lastBanner && withoutEnded(lastBanner);
  /** Whether this stay read the bundle itself; only then does a window open. */
  let bannerIsRead = false;
  let closed = banner && !isMember ? closedOnDevice() : none;
  /** The notices the member's record has answered for. */
  let compared = none;
  let isWaitOver = false;
  let windowRows: readonly WindowNotice[] | null = null;
  const closedHere = new Set<string>();
  const unsaved = new Set<string>();
  /** Ended notices the service still answered with, with the end they had. */
  const leftOut = new Set<string>();

  let bannerRead: AbortController | undefined;
  let recordRead: AbortController | undefined;
  let textRead: AbortController | undefined;
  const saves = new Set<AbortController>();
  let endTimer: ReturnType<typeof setTimeout> | undefined;
  let waitTimer: ReturnType<typeof setTimeout> | undefined;

  const listeners = new Set<() => void>();
  let shown = nothingShown;

  const owesRecord = () =>
    isMember && banner !== null && banner.items.some(({ id }) => !compared.has(id));
  const leftOutKey = ({ id, expiresAt }: GlobalNoticePreview) => `${id} ${expiresAt}`;

  function draw() {
    const now = new Date();
    const open = (banner?.items ?? []).filter(({ id }) => !closedHere.has(id) && !closed.has(id));
    if (banner) lastBanner = isMember ? { ...banner, items: open } : banner;
    const rows = open
      .filter(({ id }) => !isMember || compared.has(id) || isWaitOver)
      .map((notice) => toNoticeRow(notice, now));
    const windowIsDue = opensWindow && mayUseRecord && windowRows === null && !textRead;
    if (windowIsDue && isMember && bannerIsRead && !owesRecord()) {
      openWindow(windowNotices(rows, setAsideToday(now)));
    }
    shown = { band: bandNotices(rows), window: windowRows ?? [] };
    listeners.forEach((listener) => listener());
  }

  // The window opens once the texts of all its notices are read, so nothing in it changes while it is open.
  function openWindow(rows: readonly NoticeRow[]) {
    if (rows.length === 0) {
      windowRows = [];
      return;
    }
    const read = new AbortController();
    textRead = read;
    const late = setTimeout(() => read.abort(), TEXT_WAIT_MS);
    void Promise.all(rows.map((row) => withText(row, read.signal))).then((notices) => {
      clearTimeout(late);
      if (textRead !== read) return;
      textRead = undefined;
      windowRows = notices
        .filter((notice) => notice !== null)
        .filter(({ id }) => !closedHere.has(id));
      draw();
    });
  }

  function cutTexts() {
    const read = textRead;
    textRead = undefined;
    read?.abort();
  }

  function endWait(over: boolean) {
    clearTimeout(waitTimer);
    waitTimer = undefined;
    isWaitOver = over;
  }

  // The session ended: nothing of the member stays, and the device's memory counts from here.
  function becomeVisitor() {
    memberIsHere = false;
    isMember = false;
    closed = closedOnDevice();
    compared = none;
    endWait(false);
    cutTexts();
  }

  function compareWithRecord() {
    if (!banner || !owesRecord()) return;
    if (!isWaitOver) waitTimer ??= setTimeout(() => (endWait(true), draw()), RECORD_WAIT_MS);
    if (!mayUseRecord || recordRead) return;
    const asked = banner.items.map(({ id }) => id);
    const read = new AbortController();
    recordRead = read;
    noticesApi
      .closed(read.signal)
      .catch(() => null)
      .then((answer) => {
        if (read.signal.aborted) return;
        recordRead = undefined;
        if (answer?.ok) {
          memberIsHere = true;
          closed = new Set(answer.data.noticeIds);
          compared = new Set([...asked, ...answer.data.noticeIds]);
          endWait(false);
          // A notice may have come while it was read.
          compareWithRecord();
        } else if (answer && isSignedOutRefusal(answer)) becomeVisitor();
        else endWait(true);
        draw();
      });
  }

  function saveClosed(id: string) {
    if (!mayUseRecord) {
      unsaved.add(id);
      return;
    }
    const save = new AbortController();
    saves.add(save);
    noticesApi
      .close(id, save.signal)
      .catch(() => null)
      .then((answer) => {
        saves.delete(save);
        if (save.signal.aborted || !answer || answer.ok || !isSignedOutRefusal(answer)) return;
        closeOnDevice(id);
        becomeVisitor();
        draw();
      });
  }

  function setBanner(next: Banner) {
    banner = next;
    compareWithRecord();
    draw();
  }

  function waitForNextEnd() {
    clearTimeout(endTimer);
    if (!banner) return;
    const { items, clockGapMs } = banner;
    const ends = items.flatMap(({ expiresAt }) => expiresAt ?? []).map((end) => Date.parse(end));
    if (ends.length === 0) return;
    const wait = Math.min(...ends) - clockGapMs - Date.now();
    endTimer =
      wait > TIMER_LIMIT_MS
        ? setTimeout(waitForNextEnd, TIMER_LIMIT_MS)
        : setTimeout(readBanner, Math.max(wait, 0));
  }

  function readBanner(retries = ENDED_RETRIES) {
    clearTimeout(endTimer);
    bannerRead?.abort();
    const read = new AbortController();
    bannerRead = read;
    void noticesApi.banner(read.signal).then((answer) => {
      if (read.signal.aborted) return;
      if (answer) takeBanner(answer, retries);
      else if (banner) {
        setBanner(withoutEnded(banner));
        waitForNextEnd();
      }
    });
  }

  function takeBanner(answer: Banner, retries: number) {
    const items = answer.items.filter((notice) => !leftOut.has(leftOutKey(notice)));
    const ended = items.filter((notice) => hasEnded(notice, answer.clockGapMs));
    bannerIsRead = true;
    if (!isMember) {
      if (answer.items.length < GLOBAL_NOTICE_BANNER_LIMIT) {
        keepClosedOnDevice(new Set(answer.items.map(({ id }) => id)));
      }
      closed = closedOnDevice();
    }
    if (ended.length > 0 && retries > 0) {
      setBanner({ ...answer, items });
      endTimer = setTimeout(() => readBanner(retries - 1), ENDED_RETRY_MS);
      return;
    }
    ended.forEach((notice) => leftOut.add(leftOutKey(notice)));
    setBanner(withoutEnded({ ...answer, items }));
    waitForNextEnd();
  }

  // A window whose texts are still read does not open over a logout; an open one stays.
  function stopRecord() {
    mayUseRecord = false;
    cutTexts();
    recordRead?.abort();
    recordRead = undefined;
    saves.forEach((save) => save.abort());
    saves.clear();
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    shown: () => shown,

    /** Begins a stay with the last bundle, if there is one. */
    start() {
      mayUseRecord = recordAllowed;
      if (memberIsHere && !isMember) {
        isMember = true;
        closed = none;
      }
      compareWithRecord();
      waitForNextEnd();
      draw();
    },
    /** The stay is over: no answer that comes later may touch the login cookies or the page. */
    stop() {
      stopRecord();
      bannerRead?.abort();
      clearTimeout(endTimer);
      endWait(isWaitOver);
    },
    /** A page of the stay opened. */
    visit: () => readBanner(),

    /** Closes a notice for good, in the band and in the window's next opening, whatever the service answers. */
    close(id: string) {
      closedHere.add(id);
      if (isMember) saveClosed(id);
      else closeOnDevice(id);
      draw();
    },
    /** The window's '닫기' and close control: none of these opens a window again today. */
    setAsideToday(ids: readonly string[]) {
      setAsideForToday(ids, new Date());
      windowRows = [];
      draw();
    },
    /** The link of a window notice without its text: that notice opens no window again today. The page change ends the window. */
    openedFromWindow(id: string) {
      setAsideForToday([id], new Date());
    },
    /** Esc and the back gesture: for this stay only. */
    dismissWindow() {
      windowRows = [];
      draw();
    },

    stopRecord,
    allowRecord() {
      mayUseRecord = true;
      const waiting = [...unsaved];
      unsaved.clear();
      waiting.forEach(saveClosed);
      compareWithRecord();
      draw();
    },
  };
}
