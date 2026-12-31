import type { ScreenItem } from './diff.mjs';

export type Token<Value> = { name: string; value: Value };
export type Tokens = { colors: Token<string>[]; sizes: Token<number>[]; radii: Token<number>[] };
export type Finding = { value: string; screens: string[]; examples: string[] };
export type FindingGroup =
  'contrast' | 'unmeasured' | 'targets' | 'sizes' | 'colors' | 'radii' | 'parts';

export function readTokens(css: string, palette?: string): Tokens;
export function over(color: string, behind: string): string;
export function contrast(first: string, second: string): number;
export function requiredContrast(size: number, weight: number): number;
export function nearestLength(tokens: Token<number>[], value: number): Token<number>;
export function nearestColor(tokens: Token<string>[], hex: string): Token<string>;
export function checkMockups(
  screens: { name: string; items: ScreenItem[] }[],
  tokens: Tokens,
): Record<FindingGroup, Finding[]>;
