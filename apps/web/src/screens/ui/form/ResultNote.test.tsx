import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ResultNote } from './ResultNote';
import { SubmitResultMessage } from './SubmitResultMessage';

const copy = {
  network: { title: '보내지 못했어요', detail: '네트워크를 확인해 주세요.' },
  server: { title: '보내지 못했어요', detail: '잠시 후 다시 시도해 주세요.' },
  capacity: { title: '잠시 지연되고 있어요', detail: null },
  throttled: { title: '잠시 제한됐어요', detail: null },
};

describe('ResultNote', () => {
  it('is told at once, takes the focus it is given and stays out of the Tab order', () => {
    const ref = createRef<HTMLDivElement>();
    render(<ResultNote tone="danger" title="실패" detail="다시" focusRef={ref} />);
    ref.current?.focus();
    expect(screen.getByRole('alert')).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent('실패다시');
    expect(screen.getByRole('alert')).toHaveAttribute('tabindex', '-1');
  });

  it('tells its tones apart by the icon too, and has no face', () => {
    const { container } = render(
      <>
        <ResultNote tone="danger" title="실패" />
        <ResultNote tone="caution" title="제한" />
      </>,
    );
    const [danger, caution] = [...container.querySelectorAll('svg')].map((icon) => icon.innerHTML);
    expect(danger).not.toBe(caution);
    for (const note of screen.getAllByRole('alert')) expect(note.className).not.toMatch(/\bbg-/);
  });
});

describe('SubmitResultMessage', () => {
  it.each([
    ['network', 'text-fg-danger'],
    ['server', 'text-fg-danger'],
    ['capacity', 'text-fg-caution'],
    ['throttled', 'text-fg-caution'],
  ] as const)('says %s in its tone, in a box or as a note', (kind, tone) => {
    const props = { result: { kind, waitSeconds: 0 }, copy, focusRef: createRef<HTMLDivElement>() };
    render(
      <>
        <SubmitResultMessage id="box" {...props} />
        <SubmitResultMessage id="note" {...props} look="note" />
      </>,
    );
    const [box, note] = screen.getAllByRole('alert');
    for (const said of [box, note]) {
      expect(said).toHaveTextContent(copy[kind].title);
      expect(said!.querySelector('svg')).toHaveClass(tone);
    }
    expect(box!.className).toMatch(/\bbg-/);
    expect(note!.className).not.toMatch(/\bbg-/);
  });
});
