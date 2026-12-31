import { describe, expect, it } from 'vitest';
import { errorType } from './error-type.js';

describe('errorType', () => {
  it.each([
    ['an error', new TypeError('a value of the request'), 'TypeError'],
    ['a thrown text', 'a value of the request', 'string'],
    ['a thrown object', { message: 'a value of the request' }, 'object'],
    ['nothing', undefined, 'undefined'],
  ])('names the kind of %s and none of its content', (_, thrown, name) => {
    expect(errorType(thrown)).toBe(name);
  });
});
