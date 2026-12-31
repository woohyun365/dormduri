import { homeProfileDetailLifestyle } from '@/test/home-profile-detail-fixtures';
import type { RoommateProfile } from '@/main/model/profile';

/**
 * What a story of a part only the pages under /main use says of it: its file, the pages that draw it and the part the
 * new screens use instead. The part and its story leave together once no page draws it. A window (`over`) stands in a
 * frame of its own on the docs page.
 */
export function oldPart({
  file,
  pages,
  instead,
  over = false,
}: {
  file: string;
  pages: string;
  instead: string;
  over?: boolean;
}) {
  return {
    docs: {
      description: {
        component: [
          `파일: \`src/${file}\``,
          `쓰는 화면: ${pages}`,
          `새 화면에서 대신 쓸 것: ${instead}`,
        ].join('\n\n'),
      },
      ...(over ? { story: { inline: false, iframeHeight: 720 } } : {}),
    },
  };
}

export const nothing = () => undefined;

export const sampleProfile: RoommateProfile = {
  id: 'sample-profile',
  nickname: '감자두리',
  gender: 'F',
  campus: 'CHUNCHEON',
  dormitoryId: 'sample-hall',
  dormitory: { id: 'sample-hall', name: '새롬관', roomType: 2, genderPolicy: 'BOTH' },
  lifestyle: homeProfileDetailLifestyle,
  intro: '조용한 생활을 좋아하고 정리를 자주 해요.',
  messageToRoommate: null,
  additional: { college: null, birthYear: null, grade: '2', mbti: 'INTJ' },
  matchScore: 87,
};
