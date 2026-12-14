import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { serviceIndependentNotice } from '@/screens/ui/model/serviceNotices';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { legalLinkCopy } from '../model/frameCopy';
import { AuthServiceFooter } from './AuthServiceFooter';

// The protection the old AuthServiceNotice test held (repository structure plan G2): the independent-service
// notice reaches the legal documents, and its words name nothing internal.
describe('AuthServiceFooter', () => {
  it('shows the independent-service notice with links to the terms and the privacy policy', () => {
    render(<AuthServiceFooter />);

    expect(screen.getByText(serviceIndependentNotice)).toBeInTheDocument();
    const links = within(screen.getByRole('navigation', { name: legalLinkCopy.name }));
    expect(links.getByRole('link', { name: legalLinkCopy.terms })).toHaveAttribute(
      'href',
      '/terms',
    );
    expect(links.getByRole('link', { name: legalLinkCopy.privacy })).toHaveAttribute(
      'href',
      '/privacy',
    );
  });

  it('names no internal wording', () => {
    const { container } = render(<AuthServiceFooter />);

    expect(container).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
  });
});
