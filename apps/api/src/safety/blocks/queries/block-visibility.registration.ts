import { Injectable } from '@nestjs/common';
import { BlockVisibilityReaderRegistry } from '#matching/public-profiles/ports/block-visibility-reader.port.js';
import { BlockVisibilityQuery } from './block-visibility.query.js';

/** Hands the block judgment to the public profiles port, which roommate search reads through too. */
@Injectable()
export class BlockVisibilityRegistration {
  constructor(registry: BlockVisibilityReaderRegistry, query: BlockVisibilityQuery) {
    registry.register(query);
  }
}
