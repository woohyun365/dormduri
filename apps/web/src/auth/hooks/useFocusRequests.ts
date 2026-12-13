import { useCallback, useState } from 'react';
import type { FocusRequest } from '@/screens/auth';

/** The part of the form the screen puts the focus on, asked for again each time `askFocus` is called. */
export function useFocusRequests<Target extends string>(initial: Target | null = null) {
  const [focus, setFocus] = useState<FocusRequest<Target> | null>(() =>
    initial ? { target: initial, id: 1 } : null,
  );
  const askFocus = useCallback((target: Target) => {
    setFocus((current) => ({ target, id: (current?.id ?? 0) + 1 }));
  }, []);
  return { focus, askFocus };
}
