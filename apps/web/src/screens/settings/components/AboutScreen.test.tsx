import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { settingsCopy } from '../model/settingsCopy';
import { AboutScreen } from './AboutScreen';

const main = () => within(screen.getByRole('main'));

describe('AboutScreen', () => {
  it('holds the legal documents and the version, and no list of open source packages', () => {
    render(<AboutScreen version="1234567" />);

    expect(main().getByText('1234567')).toBeInTheDocument();
    expect(main().getByRole('link', { name: settingsCopy.rows.terms })).toHaveAttribute(
      'href',
      '/terms',
    );
    expect(main().getByRole('link', { name: settingsCopy.rows.privacy })).toHaveAttribute(
      'href',
      '/privacy',
    );
    expect(main().getAllByRole('listitem')).toHaveLength(3);
    expect(main().queryByRole('region')).not.toBeInTheDocument();
  });
});
