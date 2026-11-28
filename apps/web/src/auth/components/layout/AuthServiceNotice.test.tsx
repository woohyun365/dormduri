import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { AuthServiceNotice } from './AuthServiceNotice';

vi.mock('next/link', () => ({
  default: ({
    children,
    ...props
  }: React.PropsWithChildren<React.AnchorHTMLAttributes<HTMLAnchorElement>>) => (
    <a {...props}>{children}</a>
  ),
}));

describe('AuthServiceNotice', () => {
  it.each(['responsive', 'compact', 'full'] as const)(
    'links the %s independent-service notice to the terms and names no internal wording',
    (copyVariant) => {
      render(<AuthServiceNotice copyVariant={copyVariant} />);

      expect(screen.getByRole('link', { name: '자세히 보기' })).toHaveAttribute('href', '/terms');
      expect(document.body).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
    },
  );
});
