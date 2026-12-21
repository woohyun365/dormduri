import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { LicenseEntry } from '@/screens/settings';

function isEntry(value: unknown): value is LicenseEntry {
  if (typeof value !== 'object' || value === null) return false;
  const { name, version, license } = value as Record<string, unknown>;
  return [name, version, license].every((part) => typeof part === 'string' && part !== '');
}

/**
 * The open source packages the build carries, from the file `scripts/write-open-source-licenses.mjs` writes before
 * `next build` and `next dev`. A missing or broken file fails the build instead of drawing an empty page.
 */
export async function readOpenSourceLicenses(
  root = process.cwd(),
): Promise<readonly LicenseEntry[]> {
  const source = await readFile(path.join(root, '.generated', 'open-source-licenses.json'), 'utf8');
  const entries: unknown = JSON.parse(source);
  if (!Array.isArray(entries) || entries.length === 0 || !entries.every(isEntry)) {
    throw new Error('오픈소스 라이선스 목록을 읽을 수 없습니다.');
  }
  return entries;
}
