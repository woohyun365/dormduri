import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- seed reference data is plain JS and intentionally imported for regression coverage
import { CAMPUS_REFERENCE_DATA } from '../../../prisma/seeds/reference/common/campus-reference-data.js';
// @ts-expect-error -- seed reference data is plain JS and intentionally imported for regression coverage
import { DORMITORY_REFERENCE_DATA } from '../../../prisma/seeds/reference/dormitories/dormitory-reference-data.js';

type DormitoryReferenceRow = {
  id: string;
  campusCode: 'CHUNCHEON' | 'SAMCHEOK' | 'DOGYE';
  nameKo: string;
  roomType: 2 | 3;
  genderPolicy: 'M' | 'F' | 'BOTH';
  matchingSupported: boolean;
  isActive: boolean;
  sortOrder: number;
};

const dormitoryReferenceData = DORMITORY_REFERENCE_DATA as DormitoryReferenceRow[];

describe('dormitory reference seed data', () => {
  it('세 캠퍼스를 운영 campus reference로 제공한다', () => {
    expect(CAMPUS_REFERENCE_DATA).toEqual([
      expect.objectContaining({ code: 'CHUNCHEON', isOperated: true }),
      expect.objectContaining({ code: 'SAMCHEOK', isOperated: true }),
      expect.objectContaining({ code: 'DOGYE', isOperated: true }),
    ]);
  });

  it('학교가 운영하는 생활관을 캠퍼스별로 제공한다', () => {
    const namesForCampus = (campusCode: DormitoryReferenceRow['campusCode']) =>
      dormitoryReferenceData
        .filter((dormitory) => dormitory.campusCode === campusCode)
        .map((dormitory) => dormitory.nameKo);

    expect(namesForCampus('CHUNCHEON')).toEqual([
      '다산관',
      '예지원',
      '국제생활관',
      '국제인재양성관',
      '새롬관',
      '이룸관',
      '다온관',
    ]);
    expect(namesForCampus('SAMCHEOK')).toEqual(['해솔관', '두타관', '언장관', '새빛관']);
    expect(namesForCampus('DOGYE')).toEqual([
      '가온관',
      '도원관',
      '황조관(2인 세대)',
      '황조관(3인 세대)',
    ]);
  });

  it('matching master row는 stable id와 최소 정책 필드만 가진다', () => {
    const ids = dormitoryReferenceData.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const row of dormitoryReferenceData) {
      expect([2, 3]).toContain(row.roomType);
      expect(['M', 'F', 'BOTH']).toContain(row.genderPolicy);
      expect(typeof row.matchingSupported).toBe('boolean');
      expect(row.isActive).toBe(true);
      expect(row).not.toHaveProperty('repairContact');
      expect(row).not.toHaveProperty('diningContact');
      expect(row).not.toHaveProperty('commonRules');
      expect(row).not.toHaveProperty('facilities');
    }
  });

  it('제한 코호트 생활관은 운영 master에 남기되 matching catalog에서는 닫는다', () => {
    expect(
      dormitoryReferenceData.filter((item) => !item.matchingSupported).map((item) => item.nameKo),
    ).toEqual(['국제생활관', '국제인재양성관', '언장관']);
  });

  it('season-lifecycle.md의 캠퍼스별 생활관 표와 같다', () => {
    const policy = readFileSync(
      path.resolve(process.cwd(), '../../docs/policies/season-lifecycle.md'),
      'utf8',
    );
    const campuses = { 춘천캠퍼스: 'CHUNCHEON', 삼척캠퍼스: 'SAMCHEOK', 도계캠퍼스: 'DOGYE' };
    const genders = { 남: 'M', 여: 'F', '남/여': 'BOTH' };
    const documented = Object.entries(campuses).flatMap(([heading, campusCode]) => {
      const section = policy.split(`### ${heading}\n`)[1]?.split('\n### ')[0] ?? '';
      return [
        ...section.matchAll(
          /^\| \*\*SL-R\d+\*\* (.+?) +\| (\d)인실 +\| (\S+) +\| (지원|미지원) +\|/gmu,
        ),
      ].map(([, nameKo, roomType, gender, matching]) => ({
        campusCode,
        nameKo,
        roomType: Number(roomType),
        genderPolicy: genders[gender as keyof typeof genders],
        matchingSupported: matching === '지원',
      }));
    });

    expect(documented).toEqual(
      dormitoryReferenceData.map(
        ({ campusCode, nameKo, roomType, genderPolicy, matchingSupported }) => ({
          campusCode,
          nameKo,
          roomType,
          genderPolicy,
          matchingSupported,
        }),
      ),
    );
  });
});
