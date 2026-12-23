'use client';

import { createContext } from 'react';

/** The unread count of a page whose screen the server draws, so its controller cannot hand the count to the bar. */
export const UnreadCountContext = createContext(0);
