import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LIFESTYLE,
  toCompleteLifestyleColumnData,
} from '#api-test/integration/_support/fixtures/lifestyle-profile.fixture.js';

describe('integration fixtures', () => {
  it('complete lifestyle helper returns persisted columns without nullable values', () => {
    const columns = toCompleteLifestyleColumnData(DEFAULT_LIFESTYLE);

    expect(Object.values(columns)).not.toContain(null);
    expect(columns.bedtime).toBe('BETWEEN_22_24');
    expect(columns.wakeTime).toBe('BETWEEN_07_08');
  });
});
