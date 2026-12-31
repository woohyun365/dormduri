import { Prisma } from '@repo/database/client';

type PrismaKnownRequestLike = Prisma.PrismaClientKnownRequestError & {
  code: string;
  meta?: {
    target?: unknown;
  };
};

export function isPrismaKnownRequestError(
  error: unknown,
  code: string,
): error is PrismaKnownRequestLike {
  return (
    (error instanceof Prisma.PrismaClientKnownRequestError && error.code === code) ||
    (typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === code) ||
    (code === 'P2002' &&
      error instanceof Error &&
      error.message.includes('Unique constraint failed'))
  );
}

/**
 * A write that a unique constraint refused. Only the client's own error counts, unlike isPrismaKnownRequestError, which
 * also takes an error of the same shape or wording.
 */
export function isUniqueConstraintError(
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export function prismaErrorTargetIncludes(error: PrismaKnownRequestLike, field: string) {
  const target = error.meta?.target;
  if (Array.isArray(target)) {
    return target.some((item) => String(item).includes(field));
  }
  if (typeof target === 'string') {
    return target.includes(field);
  }
  return error instanceof Error && error.message.includes(field);
}
