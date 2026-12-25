import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { RequiredPortsCheckModule } from '../../../platform/composition/required-ports-check.module.js';
import { NicknameMeasureRegistry } from '../../../profiles/ports/nickname-measure.port.js';
import { ProfileSafetyPortsModule } from '../../../profiles/ports/profile-safety-ports.module.js';
import { NicknameMeasureRegistration } from './nickname-measure.registration.js';

@Module({ imports: [ProfileSafetyPortsModule], providers: [NicknameMeasureRegistration] })
class RegisteringModule {}

describe('NicknameMeasureRegistration', () => {
  it.each([
    ['남아 있으면', { id: 'measure-1' }, true],
    ['남아 있지 않으면', null, false],
  ])('진행 중이거나 확정된 닉네임 조치가 %s 그대로 답한다', async (_, row, expected) => {
    const app = await Test.createTestingModule({
      imports: [RegisteringModule, RequiredPortsCheckModule],
    }).compile();
    await app.init();
    const findFirst = vi.fn().mockResolvedValue(row);

    await expect(
      app
        .get(NicknameMeasureRegistry, { strict: false })
        .isAnyStanding({ contentMeasure: { findFirst } } as never, ['measure-1', 'measure-2']),
    ).resolves.toBe(expected);

    expect(findFirst).toHaveBeenCalledExactlyOnceWith({
      where: {
        id: { in: ['measure-1', 'measure-2'] },
        targetType: 'NICKNAME',
        status: { in: ['HIDDEN', 'DELETED'] },
      },
      select: { id: true },
    });
    await app.close();
  });

  it('등록이 빠지면 이름을 적고 시작을 멈춘다', async () => {
    const app = await Test.createTestingModule({
      imports: [ProfileSafetyPortsModule, RequiredPortsCheckModule],
    }).compile();

    await expect(app.init()).rejects.toThrow(NicknameMeasureRegistry.name);
  });
});
