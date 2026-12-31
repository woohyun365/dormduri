import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CompatibilityReport } from '../CompatibilityReport';
import { oldPart, sampleProfile } from './oldPart';

const meta = {
  title: 'Old/Parts/CompatibilityReport',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/CompatibilityReport.tsx',
    pages: '프로필',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Report: Story = {
  name: '궁합',
  render: () => (
    <div className="max-w-md p-5">
      <CompatibilityReport
        userLifestyle={{ ...sampleProfile.lifestyle, bedtime: '24_02', cleanLevel: 'WEEKLY_3_UP' }}
        profileLifestyle={sampleProfile.lifestyle}
      />
    </div>
  ),
};
