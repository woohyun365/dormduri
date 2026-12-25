import { Injectable } from '@nestjs/common';
import {
  NicknameMeasureRegistry,
  type NicknameMeasurePort,
} from '../../../profiles/ports/nickname-measure.port.js';

const nicknameMeasures: NicknameMeasurePort = {
  async isAnyStanding(client, measureIds) {
    const measure = await client.contentMeasure.findFirst({
      where: {
        id: { in: [...measureIds] },
        targetType: 'NICKNAME',
        status: { in: ['HIDDEN', 'DELETED'] },
      },
      select: { id: true },
    });
    return measure !== null;
  },
};

/** Hands profiles the answer whether a measure that replaced a nickname still stands. */
@Injectable()
export class NicknameMeasureRegistration {
  constructor(registry: NicknameMeasureRegistry) {
    registry.register(nicknameMeasures);
  }
}
