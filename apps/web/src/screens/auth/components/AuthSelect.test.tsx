import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthSelect } from './AuthSelect';

const options = [
  { value: 'it', label: 'IT대학' },
  { value: 'arts', label: '문화예술대학' },
  { value: 'law', label: '법과대학' },
];
const LABEL = '단과대';
const SHEET = '단과대 선택';

function Example({ disabled = false, error }: { disabled?: boolean; error?: string }) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <>
      <AuthSelect
        label={LABEL}
        placeholder="단과대를 선택해요"
        sheetTitle={SHEET}
        closeLabel="닫기"
        hint="소속 단과대를 선택해요."
        error={error}
        options={options}
        value={value}
        onChange={setValue}
        disabled={disabled}
      />
      <button type="button">다음 칸</button>
    </>
  );
}

const realMatchMedia = window.matchMedia;

/** The width decides the form: a list beside the field from md, a sheet on phones. */
function widthIs(wide: boolean) {
  window.matchMedia = (query: string) => ({ ...realMatchMedia(query), matches: wide });
}

const field = () => screen.getByRole('combobox', { name: LABEL });
const choice = (name: string) => screen.getByRole('option', { name });

async function goBack() {
  const popped = new Promise((resolve) =>
    window.addEventListener('popstate', resolve, { once: true }),
  );
  await act(async () => {
    history.back();
    await popped;
  });
}

describe('AuthSelect', () => {
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });

  it('ties its error and hint to the field', () => {
    render(<Example error="단과대를 선택해주세요." />);
    expect(field()).toBeInvalid();
    expect(field()).toHaveAccessibleDescription('단과대를 선택해주세요. 소속 단과대를 선택해요.');
  });

  it('does not open while it is off', () => {
    render(<Example disabled />);
    fireEvent.click(field());
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
  });

  describe('beside the field', () => {
    it('opens, moves and picks with the keyboard while the focus stays on the field', () => {
      widthIs(true);
      render(<Example />);
      field().focus();
      fireEvent.keyDown(field(), { key: 'ArrowDown' });
      expect(field()).toHaveAttribute('aria-expanded', 'true');

      fireEvent.keyDown(field(), { key: 'ArrowDown' });
      expect(field()).toHaveAttribute('aria-activedescendant', choice('문화예술대학').id);
      expect(field()).toHaveFocus();

      fireEvent.keyDown(field(), { key: 'Enter' });
      expect(field()).toHaveTextContent('문화예술대학');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

      fireEvent.click(field());
      expect(choice('문화예술대학')).toHaveAttribute('aria-selected', 'true');
      expect(field()).toHaveAttribute('aria-activedescendant', choice('문화예술대학').id);
    });

    it.each([
      ['Esc', () => fireEvent.keyDown(field(), { key: 'Escape' })],
      ['a press outside', () => fireEvent.pointerDown(document.body)],
      ['Tab', () => fireEvent.keyDown(field(), { key: 'Tab' })],
    ])('closes on %s with the choice as it was', (_, close) => {
      widthIs(true);
      render(<Example />);
      fireEvent.click(field());
      fireEvent.keyDown(field(), { key: 'End' });
      close();

      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(field()).toHaveTextContent('단과대를 선택해요');
    });

    it('closes on going back instead of leaving the page', async () => {
      widthIs(true);
      render(<Example />);
      fireEvent.click(field());
      const under = history.length;
      await waitFor(() => expect(history.length).toBe(under + 1));
      await goBack();

      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(field()).toBeInTheDocument();
    });
  });

  describe('as a sheet on phones', () => {
    it('takes the focus to the choices and gives it back with the picked one', () => {
      widthIs(false);
      render(<Example />);
      field().focus();
      fireEvent.click(field());

      const sheet = screen.getByRole('dialog', { name: SHEET });
      expect(within(sheet).getByRole('listbox')).toHaveFocus();
      fireEvent.click(within(sheet).getByRole('option', { name: '법과대학' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(field()).toHaveTextContent('법과대학');
      expect(field()).toHaveFocus();
    });

    it('closes with its close control', () => {
      widthIs(false);
      render(<Example />);
      fireEvent.click(field());
      fireEvent.click(screen.getByRole('button', { name: '닫기' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(field()).toHaveTextContent('단과대를 선택해요');
    });
  });
});
