import { describe, expect, it } from 'vitest';
import type { SanctionKind, SanctionSeverity } from '../src/index.js';
import {
  sanctionHistoryStart,
  suggestSanctionStep,
  suspensionEnd,
  type SanctionHistory,
} from '../src/index.js';

const NOW = new Date('2026-12-24T03:00:00.000Z');
const YESTERDAY = new Date('2026-12-23T03:00:00.000Z');
const NOTHING: SanctionHistory = { sanctions: [], contentMeasures: [] };

const after = (
  severity: SanctionSeverity,
  kind: SanctionKind,
  row: { createdAt?: Date; revokedAt?: Date | null } = {},
) => ({
  sanctions: [{ kind, severity, createdAt: YESTERDAY, revokedAt: null, ...row }],
  contentMeasures: [],
});

describe('suggestSanctionStep', () => {
  it.each([
    ['MINOR', NOTHING, 'WARNING'],
    ['MINOR', after('MINOR', 'FEEDBACK'), 'WARNING'],
    ['MINOR', after('MINOR', 'WARNING'), 'CONTENT_RESTRICTION'],
    ['MINOR', after('MINOR', 'CONTENT_RESTRICTION'), 'SUSPENSION'],
    ['MINOR', after('MINOR', 'SUSPENSION'), 'PERMANENT_BAN'],
    ['MAJOR', NOTHING, 'CONTENT_RESTRICTION'],
    ['MAJOR', after('MAJOR', 'WARNING'), 'CONTENT_RESTRICTION'],
    ['MAJOR', after('MAJOR', 'CONTENT_RESTRICTION'), 'SUSPENSION'],
    ['MAJOR', after('MAJOR', 'SUSPENSION'), 'PERMANENT_BAN'],
    ['CRITICAL', NOTHING, 'SUSPENSION'],
    ['CRITICAL', after('CRITICAL', 'CONTENT_RESTRICTION'), 'SUSPENSION'],
    ['CRITICAL', after('CRITICAL', 'SUSPENSION'), 'PERMANENT_BAN'],
  ] as const)(
    '%s 위반은 같은 경중의 지난 제재보다 무거운 첫 단계를 제안한다',
    (severity, history, step) => {
      expect(suggestSanctionStep(severity, history, NOW)).toBe(step);
    },
  );

  it.each([
    ['MAJOR', 'MINOR', 'CONTENT_RESTRICTION'],
    ['MINOR', 'MAJOR', 'WARNING'],
    ['CRITICAL', 'MAJOR', 'SUSPENSION'],
  ] as const)(
    '첫 %s 위반은 %s 위반으로 받은 정지를 세지 않고 사다리의 첫 단계를 제안한다',
    (severity, past, step) => {
      expect(suggestSanctionStep(severity, after(past, 'SUSPENSION'), NOW)).toBe(step);
    },
  );

  it.each(['MINOR', 'MAJOR', 'CRITICAL'] as const)(
    '이미 영구정지인 회원의 %s 위반에는 경중이 달라도 영구정지를 제안한다',
    (severity) => {
      for (const past of ['MINOR', 'MAJOR', 'CRITICAL'] as const) {
        expect(suggestSanctionStep(severity, after(past, 'PERMANENT_BAN'), NOW)).toBe(
          'PERMANENT_BAN',
        );
      }
    },
  );

  it('가장 무거운 제재를 보고, 늦게 받은 가벼운 제재에 단계가 내려가지 않는다', () => {
    const history = {
      sanctions: [
        {
          kind: 'SUSPENSION',
          severity: 'MINOR',
          createdAt: new Date('2025-01-01T00:00:00.000Z'),
          revokedAt: null,
        },
        { kind: 'WARNING', severity: 'MINOR', createdAt: YESTERDAY, revokedAt: null },
      ],
      contentMeasures: [],
    } as const;
    expect(suggestSanctionStep('MINOR', history, NOW)).toBe('PERMANENT_BAN');
  });

  it('철회한 제재와 3년보다 앞선 제재는 세지 않고 3년째 되는 시각의 제재는 센다', () => {
    const start = sanctionHistoryStart(NOW);
    expect(
      suggestSanctionStep('MINOR', after('MINOR', 'SUSPENSION', { revokedAt: NOW }), NOW),
    ).toBe('WARNING');
    expect(
      suggestSanctionStep('MINOR', after('MINOR', 'SUSPENSION', { createdAt: start }), NOW),
    ).toBe('PERMANENT_BAN');
    const before = new Date(start.getTime() - 1);
    expect(
      suggestSanctionStep('MINOR', after('MINOR', 'SUSPENSION', { createdAt: before }), NOW),
    ).toBe('WARNING');
  });

  it.each([
    ['HIDDEN', 'CONTENT_RESTRICTION'],
    ['DELETED', 'CONTENT_RESTRICTION'],
    ['RESTORED', 'WARNING'],
  ] as const)('%s 임시조치가 있으면 %s 단계다', (status, step) => {
    const history = { sanctions: [], contentMeasures: [{ status, createdAt: YESTERDAY }] };
    expect(suggestSanctionStep('MINOR', history, NOW)).toBe(step);
  });
});

describe('suspensionEnd', () => {
  it('경미는 7일, 중대는 30일이고 즉시 정지는 끝이 없다', () => {
    expect(suspensionEnd('MINOR', NOW)).toEqual(new Date('2026-12-31T03:00:00.000Z'));
    expect(suspensionEnd('MAJOR', NOW)).toEqual(new Date('2027-01-23T03:00:00.000Z'));
    expect(suspensionEnd('CRITICAL', NOW)).toBeNull();
  });
});
