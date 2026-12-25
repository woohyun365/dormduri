import { Controller, Get, Param, Query } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { legalDocumentKindSchema, type LegalDocumentKind } from '@repo/legal-contract';
import { Public } from '../platform/security/access/auth-access.decorator.js';
import { parsePathParam } from '../platform/http/zod-request.js';
import { ZodRequestPipe } from '../platform/http/zod-request.pipe.js';
import { LegalService } from './application/legal.service.js';

function legalKindPipe() {
  return new ZodRequestPipe((kind: unknown) =>
    parsePathParam(legalDocumentKindSchema, kind, {
      code: 'INVALID_LEGAL_DOCUMENT_KIND',
      errorMessage: '법적 문서 종류가 올바르지 않습니다.',
      fieldName: 'kind',
    }),
  );
}

// The three readings the Web server renders public pages with (document page, article comparison, revision notices)
// skip the shared per-address limit: every visitor's page goes through the one Web address while the API does not
// trust forwarded addresses, so one crawler would put every visitor past it. The ingress limits rendered paths per
// visitor and the published version reader answers repeated reads without the database (D-LC17). The sign-up bundle,
// the old active document and the reconsent endpoints keep the limit.
@Controller('api/legal')
@Public()
export class LegalController {
  constructor(private readonly legalService: LegalService) {}

  @Get('documents/active-bundle')
  getActiveBundle() {
    return this.legalService.getActiveBundle();
  }

  @Get('documents/:kind/active')
  getActiveDocument(@Param('kind', legalKindPipe()) parsedKind: LegalDocumentKind) {
    return this.legalService.getActiveDocument(parsedKind);
  }

  // A version key that is not a real YYYY-MM-DD date is answered as an unknown version (404), not as a
  // malformed request: a version address behaves like a page address.
  @Get('documents/:kind/page')
  @SkipThrottle()
  getDocumentPage(
    @Param('kind', legalKindPipe()) parsedKind: LegalDocumentKind,
    @Query('version') version?: unknown,
  ) {
    return this.legalService.getDocumentPage(parsedKind, version);
  }

  @Get('documents/:kind/versions/:versionKey/comparison')
  @SkipThrottle()
  getVersionComparison(
    @Param('kind', legalKindPipe()) parsedKind: LegalDocumentKind,
    @Param('versionKey') versionKey: string,
  ) {
    return this.legalService.getVersionComparison(parsedKind, versionKey);
  }

  @Get('revision-notices')
  @SkipThrottle()
  getRevisionNotices() {
    return this.legalService.getRevisionNotices();
  }
}
