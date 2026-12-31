import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  entrySignalRequestSchema,
  type EntrySignalRequest,
  type EntrySignalResponse,
} from '@repo/product-metrics-contract';
import { parseRequestBody } from '#platform/http/zod-request.js';
import { ZodRequestPipe } from '#platform/http/zod-request.pipe.js';
import { Public } from '#platform/security/access/auth-access.decorator.js';
import { CountEntrySignalCommand } from './count-entry-signal.command.js';

/**
 * What a browser that is not logged in did, which the Web BFF forwards. Every value is a name of a closed list or a tag
 * of a promotion link; the client address only feeds the limit and is neither logged nor counted.
 */
@Controller('api/entry')
export class EntrySignalController {
  constructor(private readonly countSignal: CountEntrySignalCommand) {}

  @Post('signals')
  @Public()
  // Wide enough for many visitors behind one address (a campus network), and counted apart from every other route.
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @HttpCode(200)
  signal(
    @Body(new ZodRequestPipe((body: unknown) => parseRequestBody(entrySignalRequestSchema, body)))
    parsed: EntrySignalRequest,
  ): Promise<EntrySignalResponse> {
    return this.countSignal.execute(parsed);
  }
}
