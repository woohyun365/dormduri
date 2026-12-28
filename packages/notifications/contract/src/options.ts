import type { z } from 'zod';

type WithField<Options extends readonly z.ZodObject[], Field extends z.ZodRawShape> = {
  [Index in keyof Options]: Options[Index] extends z.ZodObject<infer Shape, infer Config>
    ? z.ZodObject<Shape & Field, Config>
    : never;
};

/** The same options of a union by kind, each with one more field. A strict option stays strict. */
export function withField<
  const Options extends readonly z.ZodObject[],
  Field extends z.ZodRawShape,
>(options: Options, field: Field): WithField<Options, Field> {
  return options.map((option) => option.extend(field)) as WithField<Options, Field>;
}
