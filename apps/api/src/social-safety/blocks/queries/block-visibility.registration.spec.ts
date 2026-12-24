import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { RequiredPortsCheckModule } from '../../../platform/composition/required-ports-check.module.js';
import {
  BLOCK_VISIBILITY_READER_PORT,
  BlockVisibilityReaderRegistry,
  type BlockVisibilityReaderPort,
} from '../../../public-profiles/ports/block-visibility-reader.port.js';
import { BlockVisibilityQuery } from './block-visibility.query.js';
import { BlockVisibilityRegistration } from './block-visibility.registration.js';

@Module({
  providers: [
    BlockVisibilityReaderRegistry,
    { provide: BLOCK_VISIBILITY_READER_PORT, useExisting: BlockVisibilityReaderRegistry },
  ],
  exports: [BlockVisibilityReaderRegistry, BLOCK_VISIBILITY_READER_PORT],
})
class PortModule {}

const input = { viewerUserId: 'viewer', targetUserIds: ['target'] };

async function start(
  providers: NonNullable<Parameters<typeof Test.createTestingModule>[0]['providers']>,
) {
  const testing = await Test.createTestingModule({
    imports: [PortModule, RequiredPortsCheckModule],
    providers,
  }).compile();
  return testing.init();
}

describe('BlockVisibilityRegistration', () => {
  it('answers the public profiles port with the block judgment', async () => {
    const excluded = new Set(['target']);
    const getExcludedTargetUserIds = vi.fn().mockResolvedValue(excluded);
    const app = await start([
      BlockVisibilityRegistration,
      { provide: BlockVisibilityQuery, useValue: { getExcludedTargetUserIds } },
    ]);

    const port = app.get<BlockVisibilityReaderPort>(BLOCK_VISIBILITY_READER_PORT);
    await expect(port.getExcludedTargetUserIds(input)).resolves.toBe(excluded);
    expect(getExcludedTargetUserIds).toHaveBeenCalledWith(input);
    await app.close();
  });

  it('keeps the app from starting when blocks do not register', async () => {
    await expect(start([])).rejects.toThrow(BlockVisibilityReaderRegistry.name);
  });
});
