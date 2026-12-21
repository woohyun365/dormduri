import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { inAuthRoot } from '@/screens/ui/__stories__/authRootDecorator';
import { Callout } from '@/screens/ui/form';
import { Checkbox, ChoiceGroup } from '@/screens/ui/form';
import { CAMPUS_OPTIONS } from '../../model/campusOptions';
import { GENDER_OPTIONS } from '../../model/signupAcademic';
import { signupAcademicCopy, signupConsentCopy } from '../../model/signupCopy';

const ignore = () => undefined;

// The checkbox and the side-by-side choices in every state, in one column at form width.
function ChoiceStates() {
  const [agreed, setAgreed] = useState(false);
  const [gender, setGender] = useState<'M' | 'F' | null>(null);
  return (
    <div className="flex max-w-110 flex-col gap-6">
      <Checkbox strong label={signupConsentCopy.all} checked={agreed} onChange={setAgreed} />
      <Checkbox
        label={signupConsentCopy.terms}
        hint={signupConsentCopy.termsSummary}
        checked
        onChange={ignore}
      />
      <Checkbox label={signupConsentCopy.terms} checked={false} onChange={ignore} disabled />
      <ChoiceGroup
        label={signupAcademicCopy.genderLabel}
        options={GENDER_OPTIONS}
        value={gender}
        onChange={setGender}
      />
      <ChoiceGroup
        label={signupAcademicCopy.campusLabel}
        options={CAMPUS_OPTIONS}
        value="SAMCHEOK"
        onChange={ignore}
        note={<Callout tone="caution" title={signupAcademicCopy.outsideChuncheon('삼척캠퍼스')} />}
      />
      <ChoiceGroup
        label={signupAcademicCopy.campusLabel}
        options={CAMPUS_OPTIONS}
        value={null}
        onChange={ignore}
        error={signupAcademicCopy.campusRequired}
      />
      <ChoiceGroup
        label={signupAcademicCopy.genderLabel}
        options={GENDER_OPTIONS}
        value="F"
        onChange={ignore}
        disabled
      />
    </div>
  );
}

const meta = {
  title: 'Auth/Components/Choices',
  component: ChoiceStates,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '인증 form의 고르는 칸: 네모 checkbox(모두 동의, 설명 줄, 꺼짐)와 옆으로 놓인 선택지(빈 칸, 고른 칸과 안내, 오류, 꺼짐). 고른 선택지는 점과 함께 테두리·바탕·글자 굵기로도 알 수 있습니다.',
      },
    },
  },
} satisfies Meta<typeof ChoiceStates>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark', decorators: [inAuthRoot('dark')] };
export const Light: Story = { name: 'light', decorators: [inAuthRoot('light')] };
