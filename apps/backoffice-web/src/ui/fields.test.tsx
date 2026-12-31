import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TextAreaField, TextField } from './fields';

// jsdom composes nothing: these send what Chrome sends while a syllable is composed, one more letter than `maxLength`.
type Box = HTMLInputElement | HTMLTextAreaElement;

function compose(box: Box, value: string, caret = value.length) {
  fireEvent.compositionUpdate(box);
  const event = createEvent.input(box, { target: { value }, isComposing: true });
  box.setSelectionRange(caret, caret);
  fireEvent(box, event);
}

function Kept({ start, told }: { readonly start: string; readonly told: (value: string) => void }) {
  const [value, setValue] = useState(start);
  return (
    <TextField
      id="title"
      label="제목"
      hint={`${value.length} / 5자`}
      maxLength={5}
      value={value}
      onChange={(event) => {
        told(event.target.value);
        setValue(event.target.value);
      }}
    />
  );
}
const open = (start: string) => {
  const told = vi.fn<(value: string) => void>();
  render(<Kept start={start} told={told} />);
  return { box: screen.getByRole<HTMLInputElement>('textbox'), told };
};

describe('a field with a longest length', () => {
  it('takes no letter past it while a syllable is composed', () => {
    const { box, told } = open('가나다라');
    compose(box, '가나다라ㅁ');
    compose(box, '가나다라마');
    expect(box).toHaveValue('가나다라마');
    compose(box, '가나다라마ㅂ');
    expect(box).toHaveValue('가나다라마');
    expect(screen.getByText('5 / 5자')).toBeVisible();
    expect(told).toHaveBeenLastCalledWith('가나다라마');
  });

  it('leaves the caret where it was in the middle of the text', () => {
    const { box } = open('가나다라마');
    box.setSelectionRange(2, 2);
    compose(box, '가나ㅂ다라마', 3);
    expect(box).toHaveValue('가나다라마');
    expect(box.selectionEnd).toBe(2);
  });

  // Some keyboards compose more than one syllable at a time: the last sound of one moves on to the next.
  it('takes out only what is past it when a sound moves on to the next syllable', () => {
    const { box } = open('가나다라');
    compose(box, '가나다라냇');
    compose(box, '가나다라내사');
    expect(box).toHaveValue('가나다라내');
    expect(box.selectionEnd).toBe(5);
  });

  it('keeps the longer text of an older record, which can only get shorter', () => {
    const { box } = open('가나다라마바사');
    compose(box, '가나다라마바사ㅇ');
    expect(box).toHaveValue('가나다라마바사');
    // A syllable composed over a selection leaves less than there was.
    compose(box, '가나다라마ㅂ');
    expect(box).toHaveValue('가나다라마ㅂ');
    compose(box, '가나다라마바');
    expect(box).toHaveValue('가나다라마바');
  });

  it('holds for a box that keeps its own text', () => {
    render(
      <TextAreaField id="reason" name="reason" label="사유" maxLength={3} defaultValue="가나다" />,
    );
    const box = screen.getByRole<HTMLTextAreaElement>('textbox');
    compose(box, '가나다ㄹ');
    expect(box).toHaveValue('가나다');
  });

  it('lets a field without one grow', () => {
    render(<TextField id="free" label="메모" defaultValue="가나다" />);
    const box = screen.getByRole<HTMLInputElement>('textbox');
    compose(box, '가나다ㄹ');
    expect(box).toHaveValue('가나다ㄹ');
  });
});
