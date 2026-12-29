import type { Screen } from './diff.mjs';

type SizedScreen = Screen & { width: number };

export function mayHoldResults(directory: string, repository: string): boolean;
export function reportPage(screens: SizedScreen[], ignored?: string[]): string;
export function reportText(screens: SizedScreen[]): string[];
