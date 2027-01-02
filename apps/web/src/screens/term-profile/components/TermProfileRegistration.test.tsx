import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dormitories,
  fullAnswers,
  lastTermAnswers,
  noAnswers,
  term,
} from '../__stories__/fixtures';
import {
  answersCopy,
  dormitoryRoom,
  gradeNames,
  lifestyleAnswers,
  previewCopy,
  profileCopy,
  questionTitle,
  registeredCopy,
  registrationCopy as copy,
  resumeCopy,
  reviewCopy,
  topicNames,
} from '../model/copy';
import type { TermProfileAnswers } from '../model/answers';
import type { QuestionId } from '../model/questions';
import { startRegistration, type RegistrationDraft } from '../model/registration';
import type { RegisterResult } from './PreviewStep';
import { TermProfileRegistration } from './TermProfileRegistration';

const PAST_PICK_MS = 1000;
const titleOf = (id: QuestionId) => questionTitle(id, term).join(' ');
const title = () => screen.getByRole('heading', { level: 1 });
const answer = (name: string) => screen.getByRole('radio', { name });
const button = (name: string) => screen.getByRole('button', { name });
/** A press of a mouse or a finger, as jsdom gives it: a click that counts one. */
const press = (element: HTMLElement) => {
  fireEvent.click(element, { detail: 1 });
  act(() => vi.advanceTimersByTime(PAST_PICK_MS));
};
/** What the arrow keys and a screen reader do. */
const pick = (element: HTMLElement) => {
  fireEvent.click(element, { detail: 0 });
  act(() => vi.advanceTimersByTime(PAST_PICK_MS));
};

function show(
  draft: RegistrationDraft,
  props: Partial<ComponentProps<typeof TermProfileRegistration>> = {},
) {
  const onDraftChange = vi.fn();
  const onLeave = vi.fn();
  const screenWith = (changed: typeof props = {}) => (
    <TermProfileRegistration
      term={term}
      dormitories={dormitories}
      draft={draft}
      onDraftChange={onDraftChange}
      onLeave={onLeave}
      member={{ nickname: '고요한새벽', age: 22, bear: 'plain' }}
      finding={{ from: '1월 26일' }}
      onRegister={async () => 'registered'}
      onPublish={async () => 'done'}
      onLater={() => undefined}
      {...props}
      {...changed}
    />
  );
  const { rerender } = render(screenWith());
  return {
    onDraftChange,
    onLeave,
    /** The caller gives something anew. */
    give: (changed: typeof props) => rerender(screenWith(changed)),
  };
}
const at = (place: RegistrationDraft['place'], answers = noAnswers): RegistrationDraft => ({
  answers: { ...answers, dormitoryId: 'dasan', grade: '3' },
  place,
  answeredBefore: false,
  returnTo: null,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('scrollTo', vi.fn());
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('TermProfileRegistration', () => {
  it('waits for 다음 at the dormitory, which cannot be changed later', () => {
    show(startRegistration(noAnswers));
    expect(button(copy.next)).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button(copy.next));
    expect(title()).toHaveTextContent(titleOf('dormitory'));
    expect(answer(`${dormitories[0]!.name} ${dormitoryRoom(2)}`)).toHaveFocus();

    press(answer(`${dormitories[0]!.name} ${dormitoryRoom(2)}`));
    expect(title()).toHaveTextContent(titleOf('dormitory'));
    expect(button(copy.next)).not.toHaveAttribute('aria-disabled');
    fireEvent.click(button(copy.next));
    expect(title()).toHaveTextContent(titleOf('grade'));
  });

  it('goes on by one press, and moves the focus and what is read to the new question', () => {
    const { onDraftChange } = show(at('bedtime'));
    expect(screen.queryByRole('button', { name: copy.next })).toBeNull();
    press(answer(lifestyleAnswers.bedtime['24_02']));
    expect(title()).toHaveTextContent(titleOf('wakeTime'));
    expect(title()).toHaveFocus();
    expect(screen.getByRole('radiogroup', { name: titleOf('wakeTime') })).toBeInTheDocument();
    expect(onDraftChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        place: 'wakeTime',
        answers: expect.objectContaining({
          lifestyle: expect.objectContaining({ bedtime: '24_02' }),
        }),
      }),
    );
  });

  it('shows no 다음 while a pressed answer is on its way to the next question', () => {
    show(at('bedtime'));
    fireEvent.click(answer(lifestyleAnswers.bedtime['24_02']), { detail: 1 });
    expect(answer(lifestyleAnswers.bedtime['24_02'])).toBeChecked();
    expect(screen.queryByRole('button', { name: copy.next })).toBeNull();
  });

  it('stays while the keyboard goes over the answers, and goes on by 다음', () => {
    show(at('bedtime'));
    pick(answer(lifestyleAnswers.bedtime.BEFORE_22));
    pick(answer(lifestyleAnswers.bedtime['22_24']));
    expect(title()).toHaveTextContent(titleOf('bedtime'));
    fireEvent.click(button(copy.next));
    expect(title()).toHaveTextContent(titleOf('wakeTime'));
  });

  it('goes back to an answer that stands, and on from it', () => {
    const { onLeave } = show(at('wakeTime', fullAnswers));
    fireEvent.click(button(copy.back));
    expect(title()).toHaveTextContent(titleOf('bedtime'));
    expect(title()).toHaveFocus();
    expect(answer(lifestyleAnswers.bedtime['24_02'])).toBeChecked();
    fireEvent.click(button(copy.next));
    expect(title()).toHaveTextContent(titleOf('wakeTime'));
    expect(onLeave).not.toHaveBeenCalled();
  });

  it('leaves from the first question', () => {
    const { onLeave } = show(startRegistration(noAnswers));
    fireEvent.click(button(copy.leave));
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it('passes a wish without an answer, and offers that for no habit', () => {
    show(at('smokingTolerance', fullAnswers));
    fireEvent.click(button(copy.skip));
    expect(title()).toHaveTextContent(titleOf('indoorEatingTolerance'));
    cleanup();
    show(at('bedtime'));
    expect(screen.queryByRole('button', { name: copy.skip })).toBeNull();
  });

  it('says under both questions on drinking that no one else sees the answer', () => {
    for (const id of ['drinkingFrequency', 'drinkingTolerance'] as const) {
      show(at(id, fullAnswers));
      expect(screen.getByRole('radiogroup')).toHaveAccessibleDescription(copy.drinkingNote);
      cleanup();
    }
  });

  it('takes two important topics, and tells a third why it is not taken', () => {
    show(at('importantTopics', { ...fullAnswers, importantTopics: [], mustMatchTopics: [] }));
    const topic = (name: string) => screen.getByRole('checkbox', { name });
    expect(button(copy.next)).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(topic(topicNames.DRINKING));
    expect(screen.queryByRole('switch')).toBeNull();
    fireEvent.click(topic(topicNames.SMOKING));
    fireEvent.click(topic(topicNames.INDOOR_EATING));
    expect(topic(topicNames.INDOOR_EATING)).not.toBeChecked();
    expect(topic(topicNames.INDOOR_EATING)).toHaveAccessibleDescription(copy.topicsFull);
    expect(screen.getByRole('status')).toHaveTextContent(copy.topicsFull);

    const must = screen.getByRole('switch', { name: copy.mustMatch('SMOKING') });
    expect(must).not.toBeChecked();
    fireEvent.click(must);
    expect(must).toBeChecked();
  });

  it('asks a member who left whether to go on, and goes on where they were', () => {
    const { onDraftChange } = show(at('cleanLevel', fullAnswers), { resumed: true });
    expect(title()).toHaveTextContent(resumeCopy.title.join(' '));
    expect(onDraftChange).not.toHaveBeenCalled();
    fireEvent.click(button(resumeCopy.resume));
    expect(title()).toHaveTextContent(titleOf('cleanLevel'));
    expect(title()).toHaveFocus();
  });

  it('keeps the answers of a member who starts again', () => {
    show(at('cleanLevel', fullAnswers), { resumed: true });
    fireEvent.click(button(resumeCopy.restart));
    expect(title()).toHaveTextContent(titleOf('dormitory'));
    expect(answer(`${dormitories[0]!.name} ${dormitoryRoom(2)}`)).toBeChecked();
  });

  it('lets a member of an earlier term look the answers over and put one right', () => {
    show(startRegistration(lastTermAnswers));
    fireEvent.click(answer(`${dormitories[1]!.name} ${dormitoryRoom(2)}`));
    fireEvent.click(button(copy.next));
    press(answer(gradeNames['4+']));
    expect(title()).toHaveTextContent(reviewCopy.title.join(' '));
    const habits = screen.getByRole('region', { name: reviewCopy.habits });
    fireEvent.click(
      within(habits).getByRole('button', {
        name: new RegExp(lifestyleAnswers.cleanLevel.WEEKLY_1_2),
      }),
    );
    press(answer(lifestyleAnswers.cleanLevel.WEEKLY_3_UP));
    expect(title()).toHaveTextContent(reviewCopy.title.join(' '));
    expect(screen.getByText(lifestyleAnswers.cleanLevel.WEEKLY_3_UP)).toBeInTheDocument();
    fireEvent.click(button(reviewCopy.confirm));
    expect(title()).toHaveTextContent(previewCopy.title);
  });

  describe('at the end', () => {
    const card = () => screen.getByRole('region', { name: profileCopy.card(term) });
    const registerWith = async (result: RegisterResult, props: Parameters<typeof show>[1] = {}) => {
      const onRegister = vi.fn(async () => result);
      const shown = show(at('end', fullAnswers), { ...props, onRegister });
      fireEvent.click(button(previewCopy.register));
      const dialog = screen.getByRole('alertdialog', { name: previewCopy.ask('다산관 2인실') });
      expect(onRegister).not.toHaveBeenCalled();
      await act(async () => {
        fireEvent.click(within(dialog).getByRole('button', { name: previewCopy.register }));
      });
      expect(onRegister).toHaveBeenCalledWith(fullAnswers);
      return shown;
    };

    it('shows the member as others will see them, without drinking', () => {
      show(at('end', fullAnswers));
      expect(card()).toHaveTextContent('다산관 2인실 · 3학년 · 22세');
      expect(
        within(card())
          .getAllByRole('term')
          .map((name) => name.textContent),
      ).toEqual(['취침 시간', '방 청소', '지내는 방식']);
      expect(card()).not.toHaveTextContent(lifestyleAnswers.drinkingFrequency.RARELY);
    });

    it('lets the member put any answer right, the dormitory too', () => {
      const { onLeave } = show(at('end', fullAnswers));
      fireEvent.click(button(previewCopy.answers));
      fireEvent.click(screen.getByRole('button', { name: /^기숙사/ }));
      fireEvent.click(button(copy.backOut));
      expect(title()).toHaveTextContent(answersCopy.title);
      expect(screen.getByRole('button', { name: /^기숙사/ })).toHaveFocus();
      expect(onLeave).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: /^기숙사/ }));
      fireEvent.click(answer(`${dormitories[1]!.name} ${dormitoryRoom(2)}`));
      fireEvent.click(button(copy.next));
      fireEvent.click(button(answersCopy.confirm));
      expect(card()).toHaveTextContent('새롬관 2인실');
    });

    it('asks once more before it registers, then whether to put the profile up', async () => {
      await registerWith('registered');
      expect(title()).toHaveTextContent(registeredCopy.title(term).join(' '));
      expect(title()).toHaveFocus();
      expect(button(registeredCopy.publishOn('1월 26일'))).toBeInTheDocument();
      expect(button(registeredCopy.later)).toBeInTheDocument();
    });

    it('says what failed over the button, with the answers as they were', async () => {
      await registerWith('network');
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(screen.getByRole('alert')).toHaveTextContent(previewCopy.network.title);
      expect(card()).toHaveTextContent(fullAnswers.intro);
    });

    it('asks for another dormitory when it is gone, and comes back with the rest as it was', async () => {
      await registerWith('dormitoryGone');
      expect(title()).toHaveTextContent(titleOf('dormitory'));
      expect(screen.getByRole('alert')).toHaveTextContent(copy.dormitoryGone.title);
      expect(screen.queryByRole('radio', { name: new RegExp(dormitories[0]!.name) })).toBeNull();
      fireEvent.click(answer(`${dormitories[1]!.name} ${dormitoryRoom(2)}`));
      expect(screen.queryByRole('alert')).toBeNull();
      fireEvent.click(button(copy.next));
      expect(card()).toHaveTextContent('새롬관 2인실 · 3학년');
    });

    it('says so when registering breaks off, and takes it again', async () => {
      const onRegister = vi
        .fn<(answers: TermProfileAnswers) => Promise<RegisterResult>>()
        .mockRejectedValueOnce(new Error('no answer'))
        .mockResolvedValueOnce('registered');
      show(at('end', fullAnswers), { onRegister });
      const register = async () => {
        fireEvent.click(button(previewCopy.register));
        const dialog = screen.getByRole('alertdialog');
        await act(async () => {
          fireEvent.click(within(dialog).getByRole('button', { name: previewCopy.register }));
        });
      };
      await register();
      expect(screen.getByRole('alert')).toHaveTextContent(previewCopy.failed.title);
      await register();
      expect(title()).toHaveTextContent(registeredCopy.title(term).join(' '));
    });

    it('puts the profile up once for two presses, and says what failed', async () => {
      let finish: (result: 'done' | 'failed' | 'network') => void = () => undefined;
      const onPublish = vi.fn(
        () => new Promise<'done' | 'failed' | 'network'>((done) => (finish = done)),
      );
      const onLater = vi.fn();
      await registerWith('registered', { onPublish, onLater });
      const publish = button(registeredCopy.publishOn('1월 26일'));
      fireEvent.click(publish);
      fireEvent.click(publish);
      fireEvent.click(button(registeredCopy.later));
      expect(onPublish).toHaveBeenCalledOnce();
      expect(onLater).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent(registeredCopy.publishing);
      await act(async () => finish('network'));
      expect(screen.getByRole('alert')).toHaveTextContent(registeredCopy.network.title);
      onPublish.mockRejectedValueOnce(new Error('no answer'));
      await act(async () => {
        fireEvent.click(publish);
      });
      expect(screen.getByRole('alert')).toHaveTextContent(registeredCopy.failed.title);
    });

    it('leaves the profile to the member alone when they put it off', async () => {
      const onPublish = vi.fn(async () => 'done' as const);
      const onLater = vi.fn();
      await registerWith('registered', { onPublish, onLater });
      fireEvent.click(button(registeredCopy.later));
      expect(onLater).toHaveBeenCalledOnce();
      expect(onPublish).not.toHaveBeenCalled();
    });

    it('stays registered when the dormitory leaves the list afterwards', async () => {
      const { give } = await registerWith('registered');
      give({ dormitories: dormitories.slice(1) });
      expect(title()).toHaveTextContent(registeredCopy.title(term).join(' '));
    });
  });

  it('puts the focus on the title of the list when the dormitory was asked again before it', () => {
    const answers = { ...fullAnswers, dormitoryId: 'gone' };
    show({ answers, place: 'review', answeredBefore: true, returnTo: null });
    fireEvent.click(answer(`${dormitories[1]!.name} ${dormitoryRoom(2)}`));
    fireEvent.click(button(copy.next));
    expect(title()).toHaveTextContent(reviewCopy.title.join(' '));
    expect(title()).toHaveFocus();
  });
});
