import { devices, expect, test, type Locator, type Page } from '@playwright/test';

// The frame of the tabs (screens/ui/shell): where the tabs stand at each width, that their names are whole on the
// smallest phone and with large text, and that nothing the keyboard goes to stands under the bar or the dock.
const SHELL = 'ui-membershell';
const NAMES = ['홈', '찾기', '대화', '매칭', '프로필'];

async function open(page: Page, story: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root header a').first()).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

// Chromium goes on with the old size in a container query until the next resize, so the text is enlarged before the page is
// drawn.
const enlarge = (page: Page) =>
  page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '200%';
    });
  });

const tabs = (page: Page) => page.locator('nav[aria-label="주요 화면"]:visible');
const faceOf = (link: Locator) =>
  link.evaluate((tab) => {
    const face = getComputedStyle(tab, '::before');
    return {
      drawn: face.content !== 'none',
      width: parseFloat(face.width),
      tab: tab.clientWidth,
    };
  });
const scrollToEnd = (page: Page) =>
  page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));

// The sizes are set here, so one project measures them all: the phone, whose scrollbar takes no room.
test.skip(({ isMobile }) => !isMobile, 'measured in mobile-chromium');

for (const text of ['100%', '200%']) {
  test(`every tab shows its whole name and is large enough to press with the text at ${text}`, async ({
    page,
  }) => {
    if (text === '200%') await enlarge(page);
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [834, 1112],
      [1024, 768],
      [1280, 800],
    ] as const) {
      await open(page, `${SHELL}--waiting`, width, height);
      await expect(tabs(page)).toHaveCount(1);
      const names = await tabs(page)
        .getByRole('link')
        .evaluateAll((links) =>
          links.map((link) => {
            const name = [...link.children].find(
              (part) => part.textContent && !part.matches('.sr-only, [aria-hidden]'),
            )!;
            const words = document.createRange();
            words.selectNodeContents(name);
            const box = words.getBoundingClientRect();
            const place = link.getBoundingClientRect();
            return {
              name: name.textContent,
              lines: words.getClientRects().length,
              whole: box.left >= place.left && box.right <= place.right,
              press: Math.min(place.width, place.height) >= 44,
              inside: place.left >= 0 && place.right <= window.innerWidth,
            };
          }),
        );
      expect(names, `at ${width}px`).toEqual(
        NAMES.map((name) => ({ name, lines: 1, whole: true, press: true, inside: true })),
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        `at ${width}px`,
      ).toBeLessThanOrEqual(0);
    }
  });
}

test('the tabs float over the foot of the screen under 1024px and stand in the bar from it', async ({
  page,
}) => {
  for (const [width, height, place] of [
    [390, 844, 'dock'],
    [1023, 768, 'dock'],
    [1024, 768, 'bar'],
  ] as const) {
    await open(page, `${SHELL}--long`, width, height);
    for (const move of [async () => undefined, scrollToEnd]) {
      await move(page);
      const box = (await tabs(page).boundingBox())!;
      if (place === 'dock') expect(box.y + box.height, `at ${width}px`).toBe(height - 12);
      else expect(box.y, `at ${width}px`).toBe(16);
      expect(Math.abs(box.x * 2 + box.width - width), `at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
});

test('a page opened from a tab has no dock on a phone and keeps the tabs in the bar', async ({
  page,
}) => {
  await open(page, `${SHELL}--inside`, 390, 844);
  await expect(tabs(page)).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(tabs(page)).toHaveCount(1);
});

test('the bar of an inside page stands where the logo was on a phone, and under the tabs in a wide window', async ({
  page,
}) => {
  const at = async (width: number) => {
    await page.setViewportSize({ width, height: 800 });
    return {
      logo: await page.locator('#storybook-root header').isVisible(),
      title: (await page.getByRole('heading', { level: 1 }).boundingBox())!,
      back: (await page.getByRole('link', { name: '뒤로 가기' }).boundingBox())!,
      bar: (await page.locator('.inside-bar').boundingBox())!,
    };
  };
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/iframe.html?id=${SHELL}--inside-with-bar&viewMode=story`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const phone = await at(390);
  expect(phone.logo).toBe(false);
  expect(phone.bar).toMatchObject({ y: 0, height: 56 });
  expect(Math.abs(phone.title.x * 2 + phone.title.width - 390)).toBeLessThanOrEqual(1);
  expect(Math.min(phone.back.width, phone.back.height)).toBeGreaterThanOrEqual(44);
  const wide = await at(1280);
  expect(wide.logo).toBe(true);
  expect(wide.bar.y).toBe(88);
});

test('the title of an inside page stays on one line on the smallest phone with large text', async ({
  page,
}) => {
  await enlarge(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`/iframe.html?id=${SHELL}--inside-with-bar&viewMode=story`);
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toBeVisible();
  const lines = await title.evaluate((heading) => {
    const words = document.createRange();
    words.selectNodeContents(heading);
    return words.getClientRects().length;
  });
  expect(lines).toBe(1);
});

for (const [width, text] of [
  [390, '100%'],
  [320, '100%'],
  [320, '200%'],
] as const) {
  test(`what an inside page does stands clear of its title at ${width}px with the text at ${text}`, async ({
    page,
  }) => {
    if (text === '200%') await enlarge(page);
    await page.setViewportSize({ width, height: 640 });
    await page.goto(`/iframe.html?id=${SHELL}--inside-with-end&viewMode=story`);
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toBeVisible();
    const words = await title.evaluate((heading) => {
      const range = document.createRange();
      range.selectNodeContents(heading);
      const { left, right } = range.getBoundingClientRect();
      return { left, right };
    });
    const back = (await page.getByRole('link', { name: '뒤로 가기' }).boundingBox())!;
    const end = (await page.getByRole('button', { name: '저장' }).boundingBox())!;
    expect(words.left).toBeGreaterThanOrEqual(back.x + back.width);
    expect(words.right).toBeLessThanOrEqual(end.x);
    expect(end.x + end.width).toBeLessThanOrEqual(width);
    if (width === 390) expect(Math.abs(words.left + words.right - width)).toBeLessThanOrEqual(2);
  });
}

for (const width of [390, 834, 1280]) {
  test(`what an inside bar holds is clear of the tabs' bar when the keyboard goes to it at ${width}px`, async ({
    page,
  }) => {
    // The page moves at once, and not while the next control is looked at.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 700 });
    await page.goto(`/iframe.html?id=${SHELL}--inside-with-end&viewMode=story`);
    for (const control of [
      page.getByRole('link', { name: '뒤로 가기' }),
      page.getByRole('button', { name: '저장' }),
    ]) {
      await expect(control).toBeVisible();
      // A little down, the bar of the page is under the tabs' bar; further down it has left the screen.
      for (const top of [60, 600]) {
        await control.evaluate((part: HTMLElement, to) => {
          part.blur();
          window.scrollTo({ top: to, behavior: 'instant' });
          part.focus();
        }, top);
        await expect
          .poll(
            () =>
              control.evaluate((part) => {
                const tabs = document.querySelector('#storybook-root header')!;
                const above = tabs.checkVisibility() ? tabs.getBoundingClientRect().bottom : 0;
                return part.getBoundingClientRect().top - above;
              }),
            { message: `scrolled by ${top}` },
          )
          .toBeGreaterThanOrEqual(0);
      }
    }
  });
}

test('the logo stands where the bar of the other pages has it', async ({ page }) => {
  for (const width of [390, 768, 1280, 1920]) {
    const places: number[] = [];
    for (const story of ['settings-page-me--hub', `${SHELL}--home`]) {
      await open(page, story, width, 900);
      places.push((await page.locator('#storybook-root header a').first().boundingBox())!.x);
    }
    expect(places[1], `at ${width}px`).toBe(places[0]);
  }
});

test('the tab the keyboard is on has its ring on the face it stands on, one size in every width', async ({
  page,
}) => {
  for (const [width, face] of [
    [320, 56],
    [390, 70],
    [834, 70],
  ] as const) {
    await open(page, `${SHELL}--long`, width, 844);
    const places = await tabs(page)
      .getByRole('link')
      .evaluateAll((links) =>
        links.map((link) => {
          (link as HTMLElement).focus({ focusVisible: true } as FocusOptions);
          const on = getComputedStyle(link, '::before');
          return {
            link: getComputedStyle(link).outlineStyle,
            ring: on.outlineStyle,
            // Drawn inward from the edge of the face by its own width.
            inside: -parseFloat(on.outlineOffset) >= parseFloat(on.outlineWidth),
            width: Math.round(parseFloat(on.width)),
            height: Math.round(parseFloat(on.height)),
          };
        }),
      );
    expect(places, `at ${width}px`).toEqual(
      NAMES.map(() => ({ link: 'none', ring: 'solid', inside: true, width: face, height: 58 })),
    );
  }
});

test('the chosen tab in the bar stands on a face that holds its icon, its name and its number', async ({
  page,
}) => {
  await open(page, `${SHELL}--waiting`, 1280, 800);
  for (const tab of await tabs(page).getByRole('link').all()) {
    const chosen = (await tab.getAttribute('aria-current')) === 'page';
    const face = await faceOf(tab);
    expect(face.drawn).toBe(chosen);
    if (chosen) expect(face.width).toBeCloseTo(face.tab, 0);
  }
});

test('a tab under a mouse stands on a face too, and gives it back when the mouse leaves', async ({
  browser,
  baseURL,
}) => {
  // The phone of this project has no mouse, so a window that has one is opened.
  const context = await browser.newContext({ ...devices['Desktop Chrome'], baseURL });
  const page = await context.newPage();
  await open(page, `${SHELL}--waiting`, 1280, 800);
  const drawn = async () => {
    const faces: boolean[] = [];
    for (const tab of await tabs(page).getByRole('link').all())
      faces.push((await faceOf(tab)).drawn);
    return faces;
  };
  const home = tabs(page).getByRole('link', { name: '홈' });
  await expect(home).not.toHaveAttribute('aria-current');
  expect(await drawn()).toEqual([false, true, false, false, false]);
  await home.hover();
  expect(await drawn()).toEqual([true, true, false, false, false]);
  await page.mouse.move(640, 600);
  expect(await drawn()).toEqual([false, true, false, false, false]);
  await context.close();
});

test('the whole name of the chosen tab stands on its face, with large text too', async ({
  page,
}) => {
  await enlarge(page);
  for (const width of [320, 390]) {
    for (const tab of ['home', 'profile']) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/iframe.html?id=${SHELL}--long&args=current:${tab}&viewMode=story`);
      const chosen = tabs(page).locator('a[aria-current="page"]');
      await expect(chosen).toBeVisible();
      const room = await chosen.evaluate(async (link) => {
        await document.fonts.ready;
        const face = getComputedStyle(link, '::before');
        const words = document.createRange();
        words.selectNodeContents(link.querySelector(':scope > span:last-of-type')!);
        const name = words.getBoundingClientRect();
        const place = link.getBoundingClientRect();
        const [wide, high, corner] = [face.width, face.height, face.borderRadius].map(
          parseFloat,
        ) as [number, number, number];
        // A corner larger than half the face is drawn as half of it.
        const radius = Math.min(corner, wide / 2, high / 2);
        // The lower corner of the letters, from the middle of the face: a line keeps a fifth of its height under them.
        const x = name.width / 2 - (wide / 2 - radius);
        const y =
          name.bottom - name.height / 5 - (place.top + place.height / 2) - (high / 2 - radius);
        return radius - Math.hypot(Math.max(x, 0), Math.max(y, 0));
      });
      expect(room, `${tab} at ${width}px`).toBeGreaterThanOrEqual(0);
    }
  }
});

test('the dock stands clear of a phone’s home indicator', async ({ page }) => {
  await open(page, `${SHELL}--long`, 390, 844);
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 34 } });
  await expect
    .poll(async () => {
      const box = (await tabs(page).boundingBox())!;
      return box.y + box.height;
    })
    .toBe(844 - 34);
});

for (const [name, text, foot] of [
  ['', '100%', 0],
  [' on a phone with a home indicator', '100%', 34],
  [' with large text', '200%', 34],
] as const) {
  test(`the keyboard never stands under the bar or the dock, and the page ends over the dock${name}`, async ({
    page,
  }) => {
    if (text === '200%') await enlarge(page);
    for (const [width, height] of [
      [390, 700],
      [1280, 700],
    ] as const) {
      await open(page, `${SHELL}--long`, width, height);
      if (foot > 0) {
        const devtools = await page.context().newCDPSession(page);
        await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: foot } });
      }
      // Every line is made a stop of the keyboard.
      const found = await page.evaluate(async () => {
        const root = document.querySelector('#storybook-root')!;
        const bar = root.querySelector('header')!;
        const dock = root.querySelector('.tab-dock > nav')!;
        const lines = [...root.querySelectorAll<HTMLElement>('main p')];
        const hidden: (string | null)[] = [];
        document.documentElement.style.scrollBehavior = 'auto';
        for (const line of lines) line.tabIndex = 0;
        for (const line of [...lines, ...lines.toReversed()]) {
          line.focus();
          await new Promise(requestAnimationFrame);
          const { top, bottom } = line.getBoundingClientRect();
          const floor = dock.checkVisibility()
            ? dock.getBoundingClientRect().top
            : window.innerHeight;
          if (top < bar.getBoundingClientRect().bottom || bottom > floor)
            hidden.push(line.textContent);
        }
        // The links that stay in sight move nothing.
        window.scrollTo(0, 400);
        const moved: (string | null)[] = [];
        for (const link of root.querySelectorAll<HTMLElement>('header a, .tab-dock a')) {
          if (!link.checkVisibility()) continue;
          link.focus();
          await new Promise(requestAnimationFrame);
          if (window.scrollY !== 400) moved.push(`${link.textContent} ${window.scrollY}`);
          window.scrollTo(0, 400);
        }
        return { hidden, moved };
      });
      expect(found, `at ${width}px`).toEqual({ hidden: [], moved: [] });
    }
  });
}

for (const text of ['100%', '200%']) {
  test(`the notice of a poor connection stands over the dock with the text at ${text}`, async ({
    page,
  }) => {
    if (text === '200%') await enlarge(page);
    for (const [width, height] of [
      [390, 844],
      [834, 1112],
      [1280, 800],
    ] as const) {
      await open(page, `${SHELL}--connection`, width, height);
      const { over, dock } = await page.evaluate(() => {
        const notice = document.querySelector('[data-shown] button')!.parentElement!;
        const nav = document.querySelector('.tab-dock > nav')!;
        return {
          over: notice.getBoundingClientRect().bottom,
          dock: nav.checkVisibility() ? nav.getBoundingClientRect().top : window.innerHeight,
        };
      });
      expect(over, `at ${width}px`).toBeLessThanOrEqual(dock);
    }
  });
}

test('what is read fades into its place under the bar and the tabs, which still take a press', async ({
  page,
}) => {
  /** How red the reddest point of a part of the screen is, of 255. */
  async function reddest(clip: { x: number; y: number; width: number; height: number }) {
    const picture = (await page.screenshot({ clip })).toString('base64');
    return page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(data)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      canvas.drawImage(image, 0, 0);
      const { data: points } = canvas.getImageData(0, 0, image.width, image.height);
      let most = 0;
      for (let at = 0; at < points.length; at += 4)
        most = Math.max(most, points[at]! - points[at + 1]!);
      return most;
    }, `data:image/png;base64,${picture}`);
  }

  for (const [width, height] of [
    [390, 844],
    [1280, 800],
  ] as const) {
    await open(page, `${SHELL}--long`, width, height);
    await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }));
    await page.addStyleTag({
      content:
        'main { background: #f00 } ::view-transition-group(*) { animation-duration: 20s !important }',
    });
    // The left end of the tabs, where no picture of theirs is, and the same of the bar.
    const nav = (await tabs(page).boundingBox())!;
    const bar = (await page.locator('#storybook-root header').boundingBox())!;
    const parts = [
      { x: nav.x + 24, y: nav.y + 1, width: 8, height: nav.height - 2 },
      { x: width / 2 - 230 / 2, y: 0, width: 20, height: bar.height - 1 },
    ].map((part) => ({ ...part, x: Math.max(0, part.x) }));
    const before = [];
    for (const part of parts) before.push(await reddest(part));
    await page.evaluate(() => {
      document.addEventListener('click', ({ target }) => {
        document.title = (target as Element).closest('a')?.textContent ?? 'nothing';
      });
      return document.startViewTransition(() => undefined).ready.then(() => undefined);
    });
    for (const [at, part] of parts.entries())
      expect(await reddest(part), `part ${at} at ${width}px`).toBeLessThanOrEqual(before[at]!);
    await page.mouse.click(nav.x + nav.width / 2, nav.y + nav.height / 2);
    await expect(page).toHaveTitle(/^대화/u);
  }
});

test('a low window scrolls the bar and the dock with the page', async ({ page }) => {
  await open(page, `${SHELL}--long`, 844, 390);
  expect((await tabs(page).boundingBox())!.y).toBeGreaterThan(390);
  await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }));
  const bar = (await page.locator('#storybook-root header').boundingBox())!;
  expect(bar.y + bar.height).toBeLessThan(0);
});
