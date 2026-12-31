import { readdirSync } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { promotionTagSchema } from '@repo/product-metrics-contract';
import { proxy } from '@/proxy';
import { entryPageOf, isKnownRobot, isPromotionTag, readArrival } from './entry-source';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const arrive = (
  search: string,
  referrer = '',
  userAgent = `${IPHONE} Version/18.0 Mobile/15E148 Safari/604.1`,
) => readArrival({ search, referrer, userAgent, ownHost: 'dormduri.com' });

describe('where a visitor came from', () => {
  it.each([
    ['https://www.google.com/', 'SEARCH'],
    ['https://m.search.naver.com/', 'SEARCH'],
    ['android-app://com.google.android.googlequicksearchbox/', 'SEARCH'],
    ['https://l.instagram.com/', 'SOCIAL'],
    ['https://t.co/', 'SOCIAL'],
    ['https://everytime.kr/', 'COMMUNITY'],
    ['https://m.cafe.naver.com/', 'COMMUNITY'],
    ['android-app://com.kakao.talk/', 'MESSENGER'],
    ['https://mail.google.com/', 'OTHER'],
    ['https://google.com.example/', 'OTHER'],
    ['not an address', 'UNKNOWN'],
    ['', 'UNKNOWN'],
  ])('names the address %s as %s', (referrer, channel) => {
    expect(arrive('', referrer)).toEqual({ channel });
  });

  it('takes its own address for none', () => {
    expect(arrive('', 'https://dormduri.com/')).toEqual({ channel: 'UNKNOWN' });
    expect(arrive('', 'https://www.dormduri.com/')).toEqual({ channel: 'UNKNOWN' });
  });

  it('reads the name of an app only when there is no address', () => {
    const kakao = `${IPHONE} Mobile/15E148 KAKAOTALK 11.0.0 (INAPP)`;
    expect(arrive('', '', kakao)).toEqual({ channel: 'MESSENGER' });
    expect(arrive('', 'https://www.google.com/', kakao)).toEqual({ channel: 'SEARCH' });
  });

  it.each(['gclid', 'gbraid', 'wbraid'])('names the ad click %s without its value', (name) => {
    const arrival = arrive(
      `?${name}=click-value&utm_source=a&utm_medium=b&utm_campaign=c`,
      'https://www.google.com/',
    );
    expect(arrival).toEqual({ channel: 'AD' });
  });

  it('hands on the three tags of a link, for the service to look up', () => {
    expect(
      arrive(
        '?utm_source=poster&utm_medium=print&utm_campaign=dorm-2027',
        'https://www.google.com/',
      ),
    ).toEqual({ tags: { source: 'poster', medium: 'print', campaign: 'dorm-2027' } });
  });

  it.each([
    ['one tag', '?utm_source=poster'],
    ['a tag outside the rule', '?utm_source=Someone%40mail&utm_medium=print&utm_campaign=x'],
    ['a tag given twice', '?utm_source=a&utm_source=b&utm_medium=print&utm_campaign=x'],
  ])('names %s OTHER, whatever address it came from', (_what, search) => {
    expect(arrive(search, 'https://www.google.com/')).toEqual({ channel: 'OTHER' });
  });

  it('holds the tags to the rule of the contract', () => {
    const tags = [
      'a',
      '0',
      'a-b_c',
      'a'.repeat(40),
      'a'.repeat(41),
      '',
      '-a',
      '_a',
      'A',
      '가',
      'a b',
    ];
    expect(tags.map(isPromotionTag)).toEqual(
      tags.map((tag) => promotionTagSchema.safeParse(tag).success),
    );
  });
});

describe('the first screen', () => {
  it.each([
    ['/', 'LANDING'],
    ['/signup', 'SIGNUP'],
    ['/login', 'LOGIN'],
    ['/notices/notice-1', 'NOTICE'],
    ['/privacy/versions', 'LEGAL'],
    ['/terms', 'LEGAL'],
    ['/support/faq/faq-1', 'HELP'],
    ['/find-email', 'OTHER'],
    ['/password-reset', 'OTHER'],
    ['/support/inquiries/new', null],
    ['/main', null],
    ['/no-such-page', null],
  ])('%s is %s', (pathname, page) => {
    expect(entryPageOf(pathname)).toBe(page);
  });

  // A page added later is either named here or behind the login: a visit to it is not lost without a word.
  it('names every page that opens without a login', async () => {
    const app = path.join(process.cwd(), 'src/app');
    const pages = readdirSync(app, { recursive: true, encoding: 'utf8' })
      .filter((file) => path.basename(file) === 'page.tsx')
      .map((file) => `/${path.dirname(file).replace(/^\.$/, '')}`);
    expect(pages).toContain('/support/inquiries/[id]');
    const open = [];
    for (const page of pages) {
      const answer = await proxy(new NextRequest(`http://localhost${page}`));
      if (!answer.headers.has('location')) open.push(page);
    }

    expect(open).toContain('/find-email');
    expect(pages.filter((page) => entryPageOf(page) !== null).sort()).toEqual(open.sort());
  });
});

describe('a known robot', () => {
  it.each([
    'Mozilla/5.0 AppleWebKit/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/140.0 Safari/537.36',
    'Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)',
    'facebookexternalhit/1.1',
    'Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/140.0 Safari/537.36',
  ])('is told by its name: %s', (userAgent) => {
    expect(isKnownRobot(userAgent)).toBe(true);
  });

  it.each([
    `${IPHONE} Version/18.0 Mobile/15E148 Safari/604.1`,
    `${IPHONE} Mobile/15E148 KAKAOTALK 11.0.0 (INAPP)`,
    'Mozilla/5.0 (Linux; Android 14; CUBOT P80) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36',
  ])('is not a person: %s', (userAgent) => {
    expect(isKnownRobot(userAgent)).toBe(false);
  });
});
