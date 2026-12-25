'use client';

import { useState } from 'react';

// Whether a read runs for the first time on this page. A part under the read's place waits only then: once the read was
// answered, failed or ran long the part is on the page, and reading again does not take it away (#1528).
export function useFirstReading(status: string): boolean {
  const [over, setOver] = useState(false);
  if (status === 'loading') return !over;
  if (!over) setOver(true);
  return false;
}
