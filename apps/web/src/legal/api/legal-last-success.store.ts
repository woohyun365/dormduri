import { createHash, randomUUID } from 'node:crypto';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LegalDocumentKind, LegalVersionKey } from '@repo/legal-contract';
import { getLegalLastSuccessDirectory, webEnvDefaults } from '@/config/env';

// The last successful public reading response of each request, kept in one directory: the user host named volume
// (infra/user-host/compose.yml). It outlives Web restarts, rollbacks and new images, so a new Web that starts
// while the API is down still has the last text it read. Files hold public documents only.

/** Which public reading response a file holds: the endpoint, the kind and the version key it was asked with. */
export type LegalLastSuccessKey =
  | {
      readonly endpoint: 'page';
      readonly kind: LegalDocumentKind;
      readonly versionKey: LegalVersionKey | 'current';
    }
  | {
      readonly endpoint: 'comparison';
      readonly kind: LegalDocumentKind;
      readonly versionKey: LegalVersionKey;
    }
  | { readonly endpoint: 'revision-notices' };

export interface LegalLastSuccess<T> {
  readonly response: T;
  /** When the Web last read this response from the API (ISO). */
  readonly checkedAt: string;
}

interface ResponseSchema<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

export interface LegalLastSuccessStoreOptions {
  readonly directory?: string;
}

/** The named volume target in the Web container (compose contract and Web image keep the same path). */
export const DEFAULT_LEGAL_LAST_SUCCESS_DIRECTORY = webEnvDefaults.legalLastSuccessDirectory;

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u;

// The directory exists before the Web starts (the Web image creates the volume target for its runtime user), so the
// store never creates one.
function directoryOf(options: LegalLastSuccessStoreOptions): string {
  return options.directory ?? getLegalLastSuccessDirectory();
}

// The directory is a runtime volume outside the build, so the build's file tracing must not follow these paths: a
// dynamic path would make it trace the whole project into the server output. The ignore comments tell Turbopack so.
function filePathOf(key: LegalLastSuccessKey, options: LegalLastSuccessStoreOptions): string {
  return join(/* turbopackIgnore: true */ directoryOf(options), legalLastSuccessFileName(key));
}

/**
 * One file per request key. Kinds come from the shared enum and version keys are checked `YYYY-MM-DD` dates (callers
 * never pass an unchecked value), so a name never leaves the directory and the file count stays the number of versions.
 */
export function legalLastSuccessFileName(key: LegalLastSuccessKey): string {
  if (key.endpoint === 'revision-notices') return 'revision-notices.json';
  return `${key.endpoint}.${key.kind}.${key.versionKey}.json`;
}

/**
 * Writes through a temporary file in the same directory and renames it over the final name, so a reader sees either
 * the previous complete file or the new one. A failure is the caller's to report; nothing is left half written.
 */
export async function writeLegalLastSuccess<T>(
  key: LegalLastSuccessKey,
  response: T,
  checkedAt: Date,
  options: LegalLastSuccessStoreOptions = {},
): Promise<void> {
  await writeOver(filePathOf(key, options), response, checkedAt);
}

/** {@link writeLegalLastSuccess} to a path; returns the identity ({@link fileIdentityOf}) of the file it put there. */
async function writeOver<T>(target: string, response: T, checkedAt: Date): Promise<string | null> {
  const temporary = `${target}.${randomUUID()}.tmp`;
  const body = JSON.stringify({ checkedAt: checkedAt.toISOString(), response });
  try {
    await writeFile(/* turbopackIgnore: true */ temporary, body, { encoding: 'utf8', mode: 0o600 });
    // Taken before the rename, which keeps the inode, modification time and size: a write to the same name that
    // finishes in between cannot lend its file to this one.
    const written = await fileIdentityOf(temporary);
    await rename(/* turbopackIgnore: true */ temporary, target);
    return written;
  } catch (error) {
    await rm(/* turbopackIgnore: true */ temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** How long the same response of a request is not written again (D-LC17): the checked time can lag by this much. */
export const LEGAL_LAST_SUCCESS_REWRITE_INTERVAL_MS = 10_000;

interface LastWrite {
  readonly digest: string;
  readonly writtenAtMs: number;
  /** The file this process wrote ({@link fileIdentityOf}), so a file removed or replaced since is written again. */
  readonly file: string;
}

// What this process last wrote to each file name. Names are one per request key (legalLastSuccessFileName), so it stays as
// small as the names the directory can hold; a file removed or replaced since no longer has the identity kept here.
const lastWrites = new Map<string, LastWrite>();

function digestOf(response: unknown): string {
  return createHash('sha256').update(JSON.stringify(response)).digest('hex');
}

// A write renames a new file over the name, so another write (this process or another) changes the inode and the
// modification time; a removed file has none.
async function fileIdentityOf(path: string): Promise<string | null> {
  try {
    const { ino, mtimeMs, size } = await stat(/* turbopackIgnore: true */ path);
    return `${ino}:${mtimeMs}:${size}`;
  } catch {
    return null;
  }
}

/**
 * Keeps a successful response as {@link writeLegalLastSuccess} does, except that the same response is not written again
 * within {@link LEGAL_LAST_SUCCESS_REWRITE_INTERVAL_MS} of this process writing it, while that file is still the one it
 * wrote. A different response, a clock that moved back, or a file removed or replaced since is written at once.
 */
export async function keepLegalLastSuccess<T>(
  key: LegalLastSuccessKey,
  response: T,
  checkedAt: Date,
  options: LegalLastSuccessStoreOptions = {},
): Promise<void> {
  const target = filePathOf(key, options);
  const digest = digestOf(response);
  const at = checkedAt.getTime();
  const last = lastWrites.get(target);
  if (
    last?.digest === digest &&
    at >= last.writtenAtMs &&
    at - last.writtenAtMs < LEGAL_LAST_SUCCESS_REWRITE_INTERVAL_MS
  ) {
    if ((await fileIdentityOf(target)) === last.file) {
      return;
    }
  }
  const file = await writeOver(target, response, checkedAt);
  if (file !== null) lastWrites.set(target, { digest, writtenAtMs: at, file });
}

/** The kept response of a request, or null when there is none or it no longer passes the public contract. */
export async function readLegalLastSuccess<T>(
  key: LegalLastSuccessKey,
  schema: ResponseSchema<T>,
  options: LegalLastSuccessStoreOptions = {},
): Promise<LegalLastSuccess<T> | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      await readFile(/* turbopackIgnore: true */ filePathOf(key, options), 'utf8'),
    );
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const { checkedAt, response } = parsed as { checkedAt?: unknown; response?: unknown };
  if (typeof checkedAt !== 'string' || !ISO_INSTANT.test(checkedAt)) return null;
  const checked = schema.safeParse(response);
  return checked.success ? { response: checked.data, checkedAt } : null;
}

/** Removes the kept response of a request; a missing file is not an error. */
export async function removeLegalLastSuccess(
  key: LegalLastSuccessKey,
  options: LegalLastSuccessStoreOptions = {},
): Promise<void> {
  await rm(/* turbopackIgnore: true */ filePathOf(key, options), { force: true });
}
