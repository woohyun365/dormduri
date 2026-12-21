import { z } from 'zod';

// Same rule as isoDateTimeStringSchema of @repo/shared/date. The notifications contract depends on zod only, because
// @repo/shared must not become a dependency of a domain contract (packages/notifications/contract/README.md).
export const isoDateTimeStringSchema = z.iso.datetime({ offset: true });
