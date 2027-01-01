import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readQr } from '@/test/read-qr';
import {
  noPromotionLinks,
  posterLink,
  promotionLinks,
} from '@/ui/__stories__/product-metrics-fixtures';
import { LinksScreen } from './LinksScreen';

// 홍보 링크: what is copied and what the QR code opens are the address of that link, and only an operator who may write makes
// or ends one.

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const SIGNUP_ADDRESS =
  'https://dormduri.com/signup?utm_source=poster&utm_medium=print&utm_campaign=dorm';
const fetchMock = vi.fn<typeof fetch>();
const respond = (status: number, body: unknown) => Response.json(body, { status });

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  vi.restoreAllMocks();
  fetchMock.mockReset();
  router.refresh.mockReset();
});

function show(canWrite = true, list = promotionLinks) {
  // user-event puts a clipboard in the page, which this reads back.
  const user = userEvent.setup();
  render(<LinksScreen list={list} canWrite={canWrite} />);
  return user;
}
/** Without CSS the narrow list and the table are both in the page; the table is the later one. */
const press = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(screen.getAllByRole('button', { name }).at(-1)!);

/** Reads the code that is on the screen. */
function readShownQr(name: string): string {
  const picture = screen.getByRole('img', { name });
  const dark = new Set(
    [
      ...picture
        .querySelector('path')!
        .getAttribute('d')!
        .matchAll(/M(\d+) (\d+)h1v1h-1z/gu),
    ].map(([, x, y]) => `${x} ${y}`),
  );
  const xs = [...dark].map((module) => Number(module.split(' ')[0]));
  const from = Math.min(...xs);
  return readQr((x, y) => dark.has(`${x + from} ${y + from}`), Math.max(...xs) - from + 1);
}

async function fillNew(user: ReturnType<typeof userEvent.setup>) {
  await press(user, '링크 만들기');
  await user.type(screen.getByLabelText('이름'), ' 기숙사 포스터 ');
  await user.selectOptions(screen.getByLabelText('경로'), '포스터·전단');
  await user.selectOptions(screen.getByLabelText('열릴 화면'), '가입');
  await user.type(screen.getByLabelText('링크에 붙는 이름'), 'dorm');
  await press(user, '만들기');
}

describe('홍보 링크', () => {
  it('lists each link with its state, its counts and its share', () => {
    show();
    const rows = within(screen.getByRole('region', { name: '홍보 링크' })).getAllByRole('row');
    expect(rows.slice(1).map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
      [
        '3월 커뮤니티 글utm_source=community · utm_medium=post · utm_campaign=march',
        '쓰는 중',
        '커뮤니티',
        '',
        '611번',
        '94명',
        '15%',
        '복사QR',
      ],
      [
        '기숙사 포스터utm_source=poster · utm_medium=print · utm_campaign=dorm',
        '쓰는 중',
        '포스터·전단',
        '',
        '214번',
        '37명',
        '17%',
        '복사QR',
      ],
      [
        '입학식 전단utm_source=poster · utm_medium=print · utm_campaign=entrance',
        '끝냄',
        '포스터·전단',
        '',
        '8번',
        '1명',
        '수가 적음',
        '복사QR',
      ],
    ]);
  });

  it('copies the signup address of a link that opens the signup screen', async () => {
    const user = show();
    await press(user, '기숙사 포스터 링크 복사');
    expect(await screen.findByRole('status')).toHaveTextContent(
      "'기숙사 포스터' 링크를 복사했습니다.",
    );
    expect(await navigator.clipboard.readText()).toBe(SIGNUP_ADDRESS);
  });

  it('says so when the browser refuses the copy', async () => {
    const user = show();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    await press(user, '기숙사 포스터 링크 복사');
    expect(await screen.findByRole('alert')).toHaveTextContent('복사하지 못했습니다.');
  });

  it('draws a QR code that opens the same address', async () => {
    const user = show();
    await press(user, '기숙사 포스터 QR');
    expect(screen.getByRole('dialog')).toHaveTextContent(SIGNUP_ADDRESS);
    expect(readShownQr('기숙사 포스터 링크의 QR')).toBe(SIGNUP_ADDRESS);
  });

  it('makes a link with the tags of its channel and shows it', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, { link: posterLink }));
    const user = show(true, noPromotionLinks);
    await fillNew(user);
    expect(await screen.findByText('링크를 만들었습니다.')).toBeInTheDocument();
    await waitFor(() => expect(readShownQr('기숙사 포스터 링크의 QR')).toBe(SIGNUP_ADDRESS));
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/promotion-links');
    expect(JSON.parse(String(init!.body))).toEqual({
      name: '기숙사 포스터',
      channel: 'PRINT',
      page: 'SIGNUP',
      tags: { source: 'poster', medium: 'print', campaign: 'dorm' },
    });
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps the form when the name is already used', async () => {
    fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
    const user = show();
    await fillNew(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('이미 쓴 이름입니다.');
    expect(screen.getByLabelText('링크에 붙는 이름')).toHaveValue('dorm');
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it.each([
    ['is lost', () => Promise.reject(new TypeError('offline')), 1],
    [
      'does not say whether it was made',
      async () => respond(502, { error: { code: 'upstream_unavailable' } }),
      1,
    ],
    ['refuses it', async () => respond(400, { error: { code: 'invalid_request' } }), 0],
  ])(
    'keeps the form when the answer %s, and reads the list again when the link may be there',
    async (_name, answer, reads) => {
      fetchMock.mockImplementationOnce(answer);
      const user = show();
      await fillNew(user);
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.getByLabelText('링크에 붙는 이름')).toHaveValue('dorm');
      expect(router.refresh).toHaveBeenCalledTimes(reads);
    },
  );

  it('ends a link after a confirmation, and has nothing to end on an ended one', async () => {
    fetchMock.mockResolvedValueOnce(
      respond(200, { link: { ...posterLink, endedAt: posterLink.createdAt } }),
    );
    const user = show();
    await press(user, '기숙사 포스터 QR');
    await press(user, '링크 끝내기');
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: '링크 끝내기' }),
    );
    expect(await screen.findByText("'기숙사 포스터' 링크를 끝냈습니다.")).toBeInTheDocument();
    expect(fetchMock.mock.calls[0]![0]).toBe(`/api/promotion-links/${posterLink.id}/end`);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await press(user, '입학식 전단 QR');
    expect(screen.queryByRole('button', { name: '링크 끝내기' })).toBeNull();
  });

  it('says a link was ended already and reads the list again', async () => {
    fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
    const user = show();
    await press(user, '기숙사 포스터 QR');
    await press(user, '링크 끝내기');
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: '링크 끝내기' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('이미 끝낸 링크입니다.');
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('says how many days the counts leave out', () => {
    show(true, { ...promotionLinks, daysNotCounted: 3 });
    expect(
      screen.getByText('어제까지 센 수입니다. 세지 않은 3일은 합계에서 뺐습니다.'),
    ).toBeInTheDocument();
  });

  it('saves a picture that opens the same address, with an empty edge', async () => {
    const painted: { style: string; at: readonly number[] }[] = [];
    const context = {
      fillStyle: '',
      fillRect(...at: number[]) {
        painted.push({ style: this.fillStyle, at });
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as CanvasRenderingContext2D & ImageBitmapRenderingContext,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
      done(new Blob(['png'], { type: 'image/png' })),
    );
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = () => 'blob:qr';
        static override revokeObjectURL = () => undefined;
      },
    );
    const user = show();
    await press(user, '기숙사 포스터 QR');
    await press(user, '그림 받기');
    expect(saved).toEqual(['qr-dorm.png']);

    const [paper, ...modules] = painted;
    const [left, top, width, height] = paper!.at as [number, number, number, number];
    expect([paper!.style, left, top, width]).toEqual(['white', 0, 0, height]);
    expect(new Set(modules.map(({ style }) => style))).toEqual(new Set(['black']));
    const cell = modules[0]!.at[2]!;
    const dark = new Set(modules.map(({ at }) => `${at[0]! / cell} ${at[1]! / cell}`));
    const side = width / cell - 8;
    expect(readQr((x, y) => dark.has(`${x + 4} ${y + 4}`), side)).toBe(SIGNUP_ADDRESS);
  });

  it('says so when the picture could not be made', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const user = show();
    await press(user, '기숙사 포스터 QR');
    await press(user, '그림 받기');
    expect(await screen.findByRole('alert')).toHaveTextContent('그림을 만들지 못했습니다.');
  });

  it('lets an operator who only reads copy a link and nothing else', async () => {
    const user = show(false);
    expect(screen.queryByRole('button', { name: '링크 만들기' })).toBeNull();
    await press(user, '기숙사 포스터 QR');
    expect(screen.queryByRole('button', { name: '링크 끝내기' })).toBeNull();
  });
});
