'use client';

import { useState } from 'react';

// Whether a read of the page runs for the first time. Its box is blank only then: after a read that failed the names of
// its rows are on the page, and reading again does not take them away (#1528).
export function useFirstReading(reading: boolean): boolean {
  const [over, setOver] = useState(false);
  if (!reading && !over) setOver(true);
  return reading && !over;
}
