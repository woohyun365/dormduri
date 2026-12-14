import assert from 'node:assert/strict';
import test from 'node:test';

import { validateJson } from './json-schema.mjs';

const valid = (schema, value) =>
  assert.deepEqual(validateJson(schema, value), [], JSON.stringify(value));
const invalid = (schema, value, message) =>
  assert.deepEqual(validateJson(schema, value), [message], JSON.stringify(value));

test('type: integer is a whole number, number is finite, and a list allows any of its types', () => {
  valid({ type: 'integer' }, 2);
  invalid({ type: 'integer' }, 1.5, '$: expected integer, got number');
  valid({ type: 'number' }, 1.5);
  valid({ type: 'number' }, 2);
  invalid({ type: 'number' }, Number.NaN, '$: expected number, got number');
  valid({ type: ['string', 'null'] }, null);
  invalid({ type: ['string', 'null'] }, [], '$: expected string|null, got array');
  invalid({ type: 'object' }, null, '$: expected object, got null');
  // A type mismatch stops the checks of that value.
  invalid({ type: 'string', minLength: 3 }, 5, '$: expected string, got integer');
});

test('const and enum compare values whatever their key order', () => {
  valid({ const: { a: 1, b: [1, 2] } }, { b: [1, 2], a: 1 });
  invalid({ const: { a: 1 } }, { a: 2 }, '$: expected {"a":1}');
  invalid({ const: [1, 2] }, [2, 1], '$: expected [1,2]');
  valid({ enum: ['x', { a: 1, b: 2 }] }, { b: 2, a: 1 });
  invalid({ enum: ['x', 'y'] }, 'z', '$: not one of "x", "y"');
  valid({ const: false }, false);
  invalid({ const: null }, 0, '$: expected null');
});

test('string bounds and pattern hold at their limits and apply to strings only', () => {
  const schema = { minLength: 2, maxLength: 3, pattern: '^a' };
  valid(schema, 'ab');
  valid(schema, 'abc');
  invalid(schema, 'a', '$: shorter than 2');
  invalid(schema, 'abcd', '$: longer than 3');
  invalid(schema, 'bc', '$: does not match ^a');
  valid(schema, 5);
});

test('number bounds hold at their limits and apply to numbers only', () => {
  const schema = { minimum: 1, maximum: 2 };
  valid(schema, 1);
  valid(schema, 2);
  invalid(schema, 0.5, '$: below 1');
  invalid(schema, 2.5, '$: above 2');
  valid({ exclusiveMinimum: 0 }, 0.1);
  invalid({ exclusiveMinimum: 0 }, 0, '$: not above 0');
  valid(schema, '0');
});

test('array bounds, unique items and items hold at their limits and apply to arrays only', () => {
  const schema = { minItems: 1, maxItems: 2, uniqueItems: true, items: { type: 'integer' } };
  valid(schema, [1]);
  valid(schema, [1, 2]);
  invalid(schema, [], '$: fewer than 1 items');
  invalid(schema, [1, 2, 3], '$: more than 2 items');
  invalid(schema, [1, 1], '$: items are not unique');
  invalid(
    { uniqueItems: true },
    [
      { a: 1, b: 2 },
      { b: 2, a: 1 },
    ],
    '$: items are not unique',
  );
  valid({ uniqueItems: false }, [1, 1]);
  invalid(schema, [1, 'x'], '$[1]: expected integer, got string');
  valid(schema, 'not an array');
});

test('objects check required fields, known properties and additional properties', () => {
  const schema = {
    type: 'object',
    required: ['a'],
    properties: { a: { type: 'integer' } },
    additionalProperties: false,
  };
  valid(schema, { a: 1 });
  invalid(schema, {}, '$: missing field a');
  invalid(schema, { a: 'x' }, '$.a: expected integer, got string');
  invalid(schema, { a: 1, b: 2 }, '$: field b is not in the schema');
  const open = { type: 'object', additionalProperties: { type: 'string' } };
  valid(open, { b: 'x' });
  invalid(open, { b: 1.5 }, '$.b: expected string, got number');
  valid({ type: 'object' }, { b: 1 });
  valid({ required: ['a'] }, ['a']);
});

test('anyOf passes when one option passes and $ref reads a definition', () => {
  const schema = {
    $defs: { name: { type: 'string', minLength: 1 } },
    anyOf: [{ $ref: '#/$defs/name' }, { type: 'null' }],
  };
  valid(schema, 'x');
  valid(schema, null);
  invalid(schema, '', '$: matches none of anyOf');
  invalid(schema, 1, '$: matches none of anyOf');
  assert.throws(() => validateJson({ $ref: '#/$defs/missing' }, 1), /unsupported schema \$ref/u);
  assert.throws(() => validateJson({ $ref: 'other.json' }, 1), /unsupported schema \$ref/u);
});
