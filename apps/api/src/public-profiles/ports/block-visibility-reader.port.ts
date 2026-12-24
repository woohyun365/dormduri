import { Injectable } from '@nestjs/common';
import { RequiredPort } from '../../platform/composition/required-port.js';

export const BLOCK_VISIBILITY_READER_PORT = Symbol('BLOCK_VISIBILITY_READER_PORT');

/** Which of the targets a block hides from the viewer, in either direction. Safety owns blocks and the judgment. */
export interface BlockVisibilityReaderPort {
  getExcludedTargetUserIds(input: {
    viewerUserId: string;
    targetUserIds: readonly string[];
  }): Promise<ReadonlySet<string>>;
}

@Injectable()
export class BlockVisibilityReaderRegistry
  extends RequiredPort<BlockVisibilityReaderPort>
  implements BlockVisibilityReaderPort
{
  getExcludedTargetUserIds(
    input: Parameters<BlockVisibilityReaderPort['getExcludedTargetUserIds']>[0],
  ) {
    return this.implementation.getExcludedTargetUserIds(input);
  }
}
