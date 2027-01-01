'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { mayBeDone, postBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { success, useFailure, type ResultMessage } from '@/ui/result-message';

type FailureCode = Parameters<ReturnType<typeof useFailure>>[0];

/**
 * After these the API may have done what was asked, or someone else closed the request first, so the page is read again.
 * An approval commits before a retention hold is carried out, and the answer can be lost in between.
 */
const stateUnsure = (code: string) => code === 'conflict' || mayBeDone(code);

/**
 * Sends a decision or a cancel from a screen that lists approval requests beside the chosen one, and says what came of it
 * (role requests, legal requests, disclosure requests and holds). A failure stays beside the row it is about; the result
 * shows under the page title. Either takes the focus, as the button that was pressed rests or leaves with the decision
 * area. When the operator chose another row meanwhile, the answer names the row it is about and neither the choice nor the
 * focus moves. The page is read again after a success and after a failure that leaves the state unsure.
 */
export function useRequestDecision({
  shownId,
  failureKey = shownId,
  messageKey,
  readAgain,
}: {
  /** The row the detail shows now. */
  readonly shownId: string | null;
  /** The last failure goes when this changes: the shown row, unless the screen has more to tell rows apart. */
  readonly failureKey?: string | null;
  /** The last result goes when this changes: the list the screen shows. */
  readonly messageKey: string | null;
  /** Reads the page again. `left`: another row was chosen since, and stays chosen. */
  readonly readAgain: (id: string, left: boolean) => void;
}) {
  const failure = useFailure();
  const [pending, setPending] = useState(false);
  const [rereading, startReread] = useTransition();
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const [failedCode, setFailedCode] = useState<FailureCode | null>(null);

  const [readFailureKey, setReadFailureKey] = useState(failureKey);
  if (readFailureKey !== failureKey) {
    setReadFailureKey(failureKey);
    setFailedCode(null);
  }
  const [readMessageKey, setReadMessageKey] = useState(messageKey);
  if (readMessageKey !== messageKey) {
    setReadMessageKey(messageKey);
    setMessage(null);
  }

  const shown = useRef(shownId);
  useEffect(() => {
    shown.current = shownId;
  }, [shownId]);
  const resultRef = useRef<HTMLDivElement>(null);
  const focusResult = useRef(false);
  useEffect(() => {
    if (!message || !focusResult.current) return;
    focusResult.current = false;
    resultRef.current?.focus();
  }, [message]);

  // The words of a failure take the focus when they are drawn. Read again, the page can draw them in another place (the
  // decision area is gone with a closed request): the focus follows, unless the operator holds it elsewhere by then.
  const failureFocus = useRef<'none' | 'due' | 'given'>('none');
  useEffect(() => {
    if (failedCode === null) failureFocus.current = 'none';
  }, [failedCode]);
  const failureRef = useCallback((words: HTMLDivElement | null) => {
    if (!words || failureFocus.current === 'none') return;
    if (failureFocus.current === 'given' && document.activeElement !== document.body) return;
    failureFocus.current = 'given';
    words.focus();
  }, []);

  const isShown = (id: string) => shown.current === id;

  function reread(id: string) {
    startReread(() => readAgain(id, !isShown(id)));
  }

  /** Runs one action of the screen while its buttons wait, with the last words taken away. */
  async function run<Result>(action: () => Promise<Result>): Promise<Result> {
    setPending(true);
    setMessage(null);
    setFailedCode(null);
    const result = await action();
    setPending(false);
    return result;
  }

  /** Says a failure beside its row, or under the page title with the row's name when another one was chosen since. */
  function fail(id: string, code: FailureCode, named: string) {
    if (isShown(id)) {
      failureFocus.current = 'due';
      setFailedCode(code);
      return;
    }
    const said = failure(code);
    setMessage({ ...said, text: `${named} ${said.text}` });
  }

  async function send<Answer>({
    id,
    name,
    path,
    body,
    done,
    onDone,
  }: {
    /** The row the action is on. */
    readonly id: string;
    /** What the row is called in words shown away from it, such as `요청 1a2b3c4d`. */
    readonly name: string;
    readonly path: `/api/${string}`;
    readonly body?: unknown;
    /** The words of a success. */
    readonly done: string;
    /** Takes the answer before the page is read again; `leaving` when it sent the operator to another page instead. */
    readonly onDone?: (answer: Answer) => 'leaving' | void;
  }) {
    const result = await run(() => withReauthentication(() => postBff<Answer>(path, body)));
    if (!result.ok) {
      fail(id, result.code, `${name}을(를) 처리하지 못했습니다.`);
      if (stateUnsure(result.code)) reread(id);
      return;
    }
    if (onDone?.(result.data) === 'leaving') return;
    const left = !isShown(id);
    focusResult.current = !left;
    setMessage(success(left ? `${name}: ${done}` : done));
    reread(id);
  }

  return {
    /** An action is on its way. */
    pending,
    /** The page is being read again after one. */
    rereading,
    message,
    setMessage,
    /** Goes to the `Notice` that draws `message`. */
    resultRef,
    failedCode,
    failure: failedCode && failure(failedCode),
    /** Goes to every `Notice` that draws `failure`. */
    failureRef,
    clearFailure: () => setFailedCode(null),
    isShown,
    reread,
    run,
    fail,
    send,
  };
}
