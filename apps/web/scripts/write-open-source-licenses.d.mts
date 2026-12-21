export type OpenSourceLicense = { name: string; version: string; license: string };

export function toLicenseEntries(
  report: Record<string, { name: string; versions: string[]; license: string }[]>,
): OpenSourceLicense[];

export function writeOpenSourceLicenses(options?: {
  root?: string;
  readReport?: (root: string) => string;
}): { target: string; count: number };
