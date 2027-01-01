import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { publicProfileTombstoneSchema } from '@repo/profile-contract';
import { RESPONSE_TEXT_FIELDS } from './response-copy-inventory.fixture.js';

const packagesRoot = join(process.cwd(), '../../packages');

interface PackageManifest {
  name: string;
  exports: Record<string, unknown>;
}

const readManifest = (directory: string) =>
  JSON.parse(
    readFileSync(join(packagesRoot, directory, 'package.json'), 'utf8'),
  ) as PackageManifest;

/** Every entry of the shared package and of each domain's contract library, a new library included. */
function contractEntries(): string[] {
  const libraries = readdirSync(packagesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => readdirSync(join(packagesRoot, entry.name)).includes('contract'))
    .map((entry) => `${entry.name}/contract`);
  return ['shared', ...libraries].flatMap((directory) => {
    const { name, exports } = readManifest(directory);
    return Object.keys(exports).map((entry) => `${name}${entry.slice(1)}`);
  });
}

/** What a client sends is not an answer. */
const REQUEST_NAME = /(Request|Query|Params|Body|Input|Command)Schema$/;
/** A value for a machine by its name: an id, a cursor, a token, a time, a version, a code or a hash. */
const MACHINE_KEY =
  /(^id|Id|Ids|Cursor|cursor|Token|token|At|Version|Code|code|Hash|Key|Revision|Digest|IdShown|Snapshot)$/;
const VALUE_TYPES = new Set([
  'any',
  'bigint',
  'boolean',
  'custom',
  'date',
  'enum',
  'literal',
  'never',
  'null',
  'number',
  'transform',
  'undefined',
  'unknown',
]);

/** What the walk reads of a zod schema. The API has no zod of its own; the schemas come from the contract libraries. */
interface Schema {
  readonly _zod: { readonly def: { readonly type: string } };
}
interface SchemaDef {
  readonly type: string;
  readonly format?: string;
  readonly checks?: readonly { readonly _zod: { readonly def: { readonly check: string } } }[];
  readonly shape: Readonly<Record<string, Schema>>;
  readonly options: readonly Schema[];
  readonly element: Schema;
  readonly valueType: Schema;
  readonly innerType: Schema;
  readonly left: Schema;
  readonly right: Schema;
  readonly in: Schema;
  readonly out: Schema;
  readonly getter: () => Schema;
}

const isSchema = (value: unknown): value is Schema =>
  typeof value === 'object' && value !== null && '_zod' in value;

const hasFormat = (def: SchemaDef) =>
  def.format !== undefined ||
  (def.checks ?? []).some((check) => check._zod.def.check === 'string_format');

/**
 * The string fields without a format or a list of values, each by the exported schema that holds it and the whole way to
 * it from there: an object without a name of its own never shares a name with another one.
 */
function freeTextFields(named: ReadonlyMap<Schema, string>): string[] {
  const fields = new Set<string>();

  const walk = (schema: Schema, from: readonly string[], above: ReadonlySet<Schema>): void => {
    if (above.has(schema)) return;
    const path = new Set(above).add(schema);
    const def = schema._zod.def as SchemaDef;
    // A schema with a name starts the way again. A named string is a value, so it keeps the key that holds it.
    const name = def.type === 'string' ? undefined : named.get(schema);
    const way = name === undefined ? from : [name];
    const into = (next: Schema, nextWay = way) => walk(next, nextWay, path);

    switch (def.type) {
      case 'string': {
        const key = way.findLast((step) => step !== '*');
        if (way.length < 2 || key === undefined || hasFormat(def) || MACHINE_KEY.test(key)) return;
        fields.add(way.join('.'));
        return;
      }
      case 'object': {
        for (const [key, value] of Object.entries(def.shape)) into(value, [...way, key]);
        return;
      }
      case 'array':
        return into(def.element);
      case 'record':
        return into(def.valueType, [...way, '*']);
      case 'union':
        return def.options.forEach((option) => into(option));
      case 'intersection':
        into(def.left);
        return into(def.right);
      case 'pipe':
        // A transform says nothing of what it makes, so its source stands for it.
        return into(def.out._zod.def.type === 'transform' ? def.in : def.out);
      case 'lazy':
        return into(def.getter());
      case 'optional':
      case 'nullable':
      case 'default':
      case 'prefault':
      case 'nonoptional':
      case 'readonly':
      case 'catch':
        return into(def.innerType);
      default:
        // A kind this walk does not know could hide a text, so it stops here and has to be taught.
        if (!VALUE_TYPES.has(def.type)) throw new Error(`unknown schema type: ${def.type}`);
    }
  };
  for (const [schema, name] of named) walk(schema, [name], new Set());
  return [...fields].sort();
}

/** The exported schemas of answers. One exported under several names goes by the first of them in the alphabet. */
async function responseSchemas(): Promise<Map<Schema, string>> {
  const schemas = new Map<Schema, string>();
  for (const entry of contractEntries()) {
    for (const [name, value] of Object.entries((await import(entry)) as Record<string, unknown>)) {
      if (!isSchema(value) || REQUEST_NAME.test(name)) continue;
      const known = schemas.get(value);
      if (known === undefined || name < known) schemas.set(value, name);
    }
  }
  return schemas;
}

describe('response copy boundary', () => {
  it('응답 contract의 글 칸은 남기는 이유가 적힌 칸뿐이다', async () => {
    const schemas = await responseSchemas();
    expect(schemas.size).toBeGreaterThan(300);

    const inventory: Record<string, Record<string, readonly string[]>> = RESPONSE_TEXT_FIELDS;
    const kept = Object.values(inventory).flatMap((schemasOfReason) =>
      Object.entries(schemasOfReason).flatMap(([schema, fields]) =>
        fields.map((field) => `${schema}.${field}`),
      ),
    );
    expect(new Set(kept).size).toBe(kept.length);
    expect(freeTextFields(schemas)).toEqual([...kept].sort());
  });

  it('응답에 더한 글 칸을 감싼 모양 그대로 찾는다', () => {
    const text = publicProfileTombstoneSchema.shape.id;
    const grownSchema = publicProfileTombstoneSchema.extend({
      headline: text.nullable(),
      hint: text.transform((value) => value.trim()),
      lines: text.array(),
      tombstone: publicProfileTombstoneSchema.shape.tombstone.extend({ caption: text.optional() }),
      nextCursor: text,
    });
    const fields = (schema: Schema) =>
      freeTextFields(new Map([[schema, 'publicProfileTombstoneSchema']]));
    const known = fields(publicProfileTombstoneSchema);

    expect(fields(grownSchema).filter((field) => !known.includes(field))).toEqual([
      'publicProfileTombstoneSchema.headline',
      'publicProfileTombstoneSchema.hint',
      'publicProfileTombstoneSchema.lines',
      'publicProfileTombstoneSchema.tombstone.caption',
    ]);
  });

  it('다른 응답에 이미 있는 이름이나 문자열을 다시 써도 새 칸으로 센다', () => {
    // `tombstone.displayName` is a kept field of the profile answer. The new answer has the same key and the same string.
    const { tombstone } = publicProfileTombstoneSchema.shape;
    const newSchema = publicProfileTombstoneSchema
      .pick({ tombstone: true })
      .extend({ tombstone: tombstone.pick({ displayName: true }) });

    expect(
      freeTextFields(
        new Map<Schema, string>([
          [publicProfileTombstoneSchema, 'publicProfileTombstoneSchema'],
          [newSchema, 'zNewResponseSchema'],
        ]),
      ),
    ).toContain('zNewResponseSchema.tombstone.displayName');
  });

  it('모르는 종류의 schema는 지나치지 않고 멈춘다', () => {
    const word = { _zod: { def: { type: 'template_literal' } } } as unknown as Schema;
    expect(() => freeTextFields(new Map([[word, 'wordSchema']]))).toThrow(
      'unknown schema type: template_literal',
    );
  });
});
