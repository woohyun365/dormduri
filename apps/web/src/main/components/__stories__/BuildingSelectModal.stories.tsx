import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BuildingSelectModal } from '../BuildingSelectModal';
import { nothing, oldPart } from './oldPart';

const halls = [
  { id: 'h1', name: '새롬관', roomType: 2, genderPolicy: 'BOTH', isOperated: true },
  { id: 'h2', name: '이룸관', roomType: 2, genderPolicy: 'BOTH', isOperated: true },
];

const meta = {
  title: 'Old/Parts/BuildingSelectModal',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/BuildingSelectModal.tsx',
    pages: '첫 화면, 프로필',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
    over: true,
  }),
  // The window reads the halls by itself; the story answers in place of the service.
  beforeEach: () => {
    const original = window.fetch;
    window.fetch = async () =>
      Response.json({
        campus: { code: 'CHUNCHEON', nameKo: '춘천캠퍼스', isOperated: true },
        items: halls,
      });
    return () => {
      window.fetch = original;
    };
  },
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Choices: Story = {
  name: '고르기',
  render: () => (
    <BuildingSelectModal campus="CHUNCHEON" gender="F" onSelect={nothing} onClose={nothing} />
  ),
};
