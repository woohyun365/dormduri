// A small JSON Schema subset validator for the eval runner's tracked schemas (scripts/ops/eval/schemas/). It reads the
// keywords those schemas use and refuses any other keyword, so a schema cannot rely on a rule this file does not check:
// type (one or a list), properties, required, additionalProperties (false or a schema), items, enum, const, pattern,
// minimum, maximum, exclusiveMinimum, minLength, maxLength, minItems, maxItems, uniqueItems, anyOf, $ref to
// `#/$defs/<name>`, and the annotations $schema, $id, title, description. Node built-in modules only.
const KEYWORDS = new Set([
  '$schema',
  '$id',
  '$defs',
  '$ref',
  'title',
  'description',
  'type',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'const',
  'pattern',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'uniqueItems',
  'anyOf',
]);

const typeOf = (value) => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
};

const matchesType = (value, type) =>
  type === 'number' ? typeof value === 'number' && Number.isFinite(value) : typeOf(value) === type;

const canonical = (value) =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );

function resolveRef(root, ref) {
  const match = /^#\/\$defs\/([A-Za-z0-9_-]+)$/u.exec(ref);
  if (!match || !root.$defs?.[match[1]]) throw new TypeError(`unsupported schema $ref ${ref}`);
  return root.$defs[match[1]];
}

function check(schema, value, path, root, errors) {
  for (const keyword of Object.keys(schema))
    if (!KEYWORDS.has(keyword)) throw new TypeError(`unsupported schema keyword ${keyword}`);
  if (schema.$ref) return check(resolveRef(root, schema.$ref), value, path, root, errors);
  if (schema.anyOf) {
    const passing = schema.anyOf.some((option) => {
      const nested = [];
      check(option, value, path, root, nested);
      return nested.length === 0;
    });
    if (!passing) errors.push(`${path}: matches none of anyOf`);
    return;
  }
  if (schema.type !== undefined) {
    const types = [schema.type].flat();
    if (!types.some((type) => matchesType(value, type))) {
      errors.push(`${path}: expected ${types.join('|')}, got ${typeOf(value)}`);
      return;
    }
  }
  if (schema.const !== undefined && canonical(schema.const) !== canonical(value))
    errors.push(`${path}: expected ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.some((option) => canonical(option) === canonical(value)))
    errors.push(
      `${path}: not one of ${schema.enum.map((item) => JSON.stringify(item)).join(', ')}`,
    );
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength)
      errors.push(`${path}: shorter than ${schema.minLength}`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength)
      errors.push(`${path}: longer than ${schema.maxLength}`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(value))
      errors.push(`${path}: does not match ${schema.pattern}`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum)
      errors.push(`${path}: below ${schema.minimum}`);
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum)
      errors.push(`${path}: not above ${schema.exclusiveMinimum}`);
    if (schema.maximum !== undefined && value > schema.maximum)
      errors.push(`${path}: above ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems)
      errors.push(`${path}: fewer than ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems)
      errors.push(`${path}: more than ${schema.maxItems} items`);
    if (schema.uniqueItems && new Set(value.map(canonical)).size !== value.length)
      errors.push(`${path}: items are not unique`);
    if (schema.items)
      value.forEach((item, index) => check(schema.items, item, `${path}[${index}]`, root, errors));
  }
  if (typeOf(value) === 'object') {
    for (const name of schema.required ?? [])
      if (!Object.hasOwn(value, name)) errors.push(`${path}: missing field ${name}`);
    for (const [name, item] of Object.entries(value)) {
      const property = schema.properties?.[name];
      if (property) check(property, item, `${path}.${name}`, root, errors);
      else if (schema.additionalProperties === false)
        errors.push(`${path}: field ${name} is not in the schema`);
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object')
        check(schema.additionalProperties, item, `${path}.${name}`, root, errors);
    }
  }
}

// Returns the list of violations ([] when the value is valid). A schema with an unsupported keyword throws.
export function validateJson(schema, value) {
  const errors = [];
  check(schema, value, '$', schema, errors);
  return errors;
}
