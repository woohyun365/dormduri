import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FaqList } from './FaqList';

const items = [
  { id: 'f1', question: '고칠 수 있나요?', answer: '네.' },
  { id: 'f2', question: '언제 열리나요?', answer: '곧.' },
] as unknown as Parameters<typeof FaqList>[0]['items'];

describe('FaqList', () => {
  afterEach(() => vi.restoreAllMocks());

  it('stands at the question of its address at once, without sliding there', () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    render(<FaqList items={items} openId="f2" />);
    expect(scroll.mock.contexts).toEqual([document.getElementById('faq-f2')]);
    expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' });
  });
});
