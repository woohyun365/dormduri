import { describe, expect, it } from 'vitest';
import {
  correctProfileBasicsRequestSchema,
  profileBasicsEditStateSchema,
} from '@repo/account-contract';

const takes = (body: unknown) => correctProfileBasicsRequestSchema.safeParse(body).success;

describe('profile basics contract', () => {
  it('takes a campus with one of its colleges, or a gender', () => {
    expect(takes({ campus: 'SAMCHEOK', collegeCode: 'SAMCHEOK_ENGINEERING' })).toBe(true);
    expect(takes({ gender: 'F' })).toBe(true);
  });

  it.each([
    ['nothing', {}],
    ['a campus without a college', { campus: 'SAMCHEOK' }],
    ['a college of another campus', { campus: 'SAMCHEOK', collegeCode: 'CHUNCHEON_IT' }],
    ['a college alone', { collegeCode: 'SAMCHEOK_ENGINEERING' }],
    ['both at once', { campus: 'SAMCHEOK', collegeCode: 'SAMCHEOK_ENGINEERING', gender: 'F' }],
    ['a gender it does not know', { gender: 'X' }],
    ['the member to change', { gender: 'F', userId: 'user-2' }],
  ])('refuses %s', (_name, body) => {
    expect(takes(body)).toBe(false);
  });

  it('says for each value why it cannot change, or null', () => {
    const state = { campusBlock: null, genderBlock: 'OPERATOR_GRANT_REQUIRED' };
    expect(profileBasicsEditStateSchema.parse(state)).toEqual(state);
    expect(profileBasicsEditStateSchema.safeParse({ campusBlock: null }).success).toBe(false);
  });
});
