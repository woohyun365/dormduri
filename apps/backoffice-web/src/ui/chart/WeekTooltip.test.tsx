import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { WeekTooltip } from './WeekTooltip';

const line = { color: 'black', mark: 'bg-black' };
const series = [
  { ...line, key: 'active', label: '이번 시즌' },
  { ...line, key: 'lastSeason', label: '지난 시즌 같은 주', without: '없음' },
];

it('tells a week that was not counted from a week the other season did not have', () => {
  const row = { week: '3/1', active: null, lastSeason: null };
  render(
    <WeekTooltip
      active
      label="3/1"
      payload={[{ payload: row, graphicalItemId: 'line' }]}
      series={series}
      unit="명"
    />,
  );
  expect(screen.getByText('이번 시즌').parentElement).toHaveTextContent('세지 않음');
  expect(screen.getByText('지난 시즌 같은 주').parentElement).toHaveTextContent('없음');
});
