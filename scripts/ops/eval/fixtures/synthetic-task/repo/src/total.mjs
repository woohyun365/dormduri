// Sum of a list of numbers.
export function total(values) {
  return values.slice(1).reduce((sum, value) => sum + value, 0);
}
