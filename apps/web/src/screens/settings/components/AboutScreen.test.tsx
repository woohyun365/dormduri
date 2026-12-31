import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { aboutCopy, settingsCopy } from '../model/settingsCopy';
import { AboutScreen } from './AboutScreen';

const licenses = [
  { name: 'react', version: '19.0.0', license: 'MIT' },
  { name: 'react', version: '18.3.1', license: 'MIT' },
  { name: 'zod', version: '4.0.0', license: 'MIT' },
];
const main = () => within(screen.getByRole('main'));

describe('AboutScreen', () => {
  it('holds the version, the legal documents and every open source package on one page', () => {
    render(<AboutScreen version="1234567" licenses={licenses} />);

    expect(main().getByText('1234567')).toBeInTheDocument();
    expect(main().getByRole('link', { name: settingsCopy.rows.terms })).toHaveAttribute(
      'href',
      '/terms',
    );
    expect(main().getByRole('link', { name: settingsCopy.rows.privacy })).toHaveAttribute(
      'href',
      '/privacy',
    );
    const list = within(main().getByRole('region', { name: aboutCopy.licenses }));
    expect(list.getAllByRole('listitem').map((row) => row.textContent)).toEqual(
      licenses.map((entry) => `${entry.name}${aboutCopy.license(entry.version, entry.license)}`),
    );
  });
});
