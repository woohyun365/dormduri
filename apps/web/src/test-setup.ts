import '@testing-library/jest-dom/vitest';

import { threadId } from 'node:worker_threads';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { resetMemory } from '@/auth/pageMemory';

afterEach(async () => {
  cleanup();
  const { cutSessionCheck } = await import('@/auth/api/session-check');
  cutSessionCheck();
  // Each test is a new document: what the pages of the last one read is not there.
  resetMemory();
});

// The files run in threads of one process, and a channel of the same name reaches them all: another file's login change
// would drop this one's memory. Each thread is a browser of its own.
const Channel = BroadcastChannel;
globalThis.BroadcastChannel = class extends Channel {
  constructor(name: string) {
    super(`${name}:${threadId}`);
  }
};

const createMediaQueryList = (query: string): MediaQueryList => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: () => undefined,
  removeListener: () => undefined,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  dispatchEvent: () => false,
});

Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  writable: true,
  value: vi.fn(createMediaQueryList),
});

Object.defineProperty(window, 'scrollTo', {
  configurable: true,
  writable: true,
  value: vi.fn(),
});

Object.defineProperty(Element.prototype, 'scrollIntoView', {
  configurable: true,
  writable: true,
  value: vi.fn(),
});

// jsdom lays nothing out, so nothing changes its size. A test of what does stubs its own.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// jsdom draws <dialog> but has none of its methods. These keep what the screens rely on: an opened dialog takes the
// focus to its first control and gives it back when it closes. Esc and the inert page behind it are the browser's own.
const focusable = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex="0"]';
const openedFrom = new WeakMap<HTMLDialogElement, Element | null>();

Object.defineProperties(HTMLDialogElement.prototype, {
  showModal: {
    configurable: true,
    writable: true,
    value(this: HTMLDialogElement) {
      openedFrom.set(this, document.activeElement);
      this.open = true;
      this.querySelector<HTMLElement>(focusable)?.focus();
    },
  },
  close: {
    configurable: true,
    writable: true,
    value(this: HTMLDialogElement) {
      if (!this.open) return;
      this.open = false;
      const opener = openedFrom.get(this);
      if (opener instanceof HTMLElement) opener.focus();
    },
  },
});
