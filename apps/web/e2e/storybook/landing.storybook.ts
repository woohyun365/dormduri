import { expect, test, type Page } from '@playwright/test';
import { heroAsk, pairSheets } from '@/screens/landing/model/landingCopy';
import { getLandingPolicyCopy } from '@/screens/landing/model/landingPolicyCopy';
import { revisionNoticeCopy } from '@/screens/ui/model/revisionNotices';

// The landing with the legal revision band (Landing/Page RevisionNotice, D-LU17): the band must not
// push the first-screen notices or the sign-up action out of the first screen, widen the page or
// unstick the header, and its privacy line names the policy by law and stands out (G-LU11).
const STORY = 'landing-page--revision-notice';
// The law's name for the privacy policy (docs/policies/legal-basis.md LB-R1), pinned as written.
const PRIVACY_NAME = '개인정보 처리방침';

async function openStory(page: Page) {
  await page.goto(`/iframe.html?id=${STORY}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

function band(page: Page) {
  return page.getByRole('complementary', { name: revisionNoticeCopy.regionLabel });
}

test.describe('Landing revision band', () => {
  test('keeps the revision band, the first-screen notices and the sign-up action in view at 390×844 (D-LU17)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openStory(page);

    const lines = band(page).getByRole('link');
    await expect(lines).toHaveCount(2);
    for (const line of await lines.all()) {
      await expect(line).toBeInViewport({ ratio: 1 });
    }
    const hero = page.locator('#hero');
    for (const id of ['service_independent_notice', 'room_selection_not_guaranteed'] as const) {
      await expect(hero.getByText(getLandingPolicyCopy(id).copy)).toBeInViewport({ ratio: 1 });
    }
    await expect(hero.locator('a[href="/signup"]')).toBeInViewport({ ratio: 1 });
  });

  test('does not overflow sideways at 320px and 1440px with the revision band (D-LU17, G-LU8)', async ({
    page,
  }) => {
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 1440, height: 900 },
    ]) {
      // The same check as e2e/landing.spec.ts: resize on a blank page, then ask the page to scroll
      // sideways.
      await page.goto('about:blank');
      await page.setViewportSize(viewport);
      await openStory(page);
      await expect(band(page)).toBeVisible();
      const scrolledX = await page.evaluate(() => {
        window.scrollTo({ left: 10_000, top: 0, behavior: 'instant' });
        return window.scrollX;
      });
      expect(scrolledX, `${viewport.width}px`).toBe(0);
    }
  });

  test('keeps the header stuck to the top once the revision band scrolls away (D-LU17)', async ({
    page,
  }) => {
    await openStory(page);
    const bandBox = await band(page).boundingBox();
    expect(bandBox).not.toBeNull();

    await page.evaluate(
      (top) => {
        window.scrollTo({ left: 0, top, behavior: 'instant' });
      },
      Math.ceil((bandBox?.height ?? 0) + 200),
    );
    await expect.poll(async () => (await page.getByRole('banner').boundingBox())?.y).toBe(0);
    await expect(band(page)).not.toBeInViewport();
  });

  test('names the privacy line by law and sets it bolder than the terms line (G-LU11, D-LU17)', async ({
    page,
  }) => {
    await openStory(page);
    const privacy = band(page).locator('a[href^="/privacy"]');
    const terms = band(page).locator('a[href^="/terms"]');

    await expect(privacy).toHaveAccessibleName(new RegExp(PRIVACY_NAME));
    const weightOf = (link: typeof privacy) =>
      link.evaluate((element) => Number(getComputedStyle(element).fontWeight));
    expect(await weightOf(privacy)).toBeGreaterThan(await weightOf(terms));
  });
});

// The three steps lie on one another on their pinned stage: wherever the scroll stops and however it gets there, one
// step at most is on the screen (Owner 2026-12-31).
test.describe('Landing steps', () => {
  // Scrolls the stage through `places` (how far it has run, and the step that is there) and then through `passes` (how
  // far, and how long it rests there), and counts the frames that had more than one step.
  async function runThrough(
    page: Page,
    asked: {
      places: readonly (readonly [run: number, there: number])[];
      passes: readonly (readonly [run: number, rest: number])[];
    },
  ) {
    await page.goto('/iframe.html?id=landing-page--default&viewMode=story');
    await expect(page.locator('body')).toHaveClass(/sb-show-main/);
    await expect(page.locator('[data-film-step]')).toHaveCount(3);

    return page.evaluate(async ({ places, passes }) => {
      const part = document.querySelector<HTMLElement>('[data-film="steps"]')!;
      const stage = part.querySelector<HTMLElement>('[data-film-stage]')!;
      const steps = [...part.querySelectorAll('[data-film-step]')].map((step) => [
        ...step.querySelectorAll('.film-words, .film-phones'),
      ]);
      const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
      const frame = () => new Promise((done) => requestAnimationFrame(done));
      const go = (run: number) =>
        window.scrollTo({
          top:
            part.getBoundingClientRect().top +
            window.scrollY +
            run * (part.clientHeight - stage.clientHeight),
          behavior: 'instant',
        });
      const shown = () =>
        steps.map((parts) => parts.map((element) => Number(getComputedStyle(element).opacity)));
      const alone = (there: number) =>
        shown().every((parts, step) => parts.every((value) => value === (step === there ? 1 : 0)));
      // Where the step stays the same it is alone before the scroll is painted, so what is read is of a later frame. The
      // step changes over some frames: a machine that paints few of them a second gets its ten, however long they take.
      const settle = async (there: number) => {
        await frame();
        await frame();
        const until = performance.now() + 1500;
        for (
          let frames = 0;
          !alone(there) && (frames < 10 || performance.now() < until);
          frames += 1
        ) {
          await frame();
        }
      };
      const count = () => shown().filter((parts) => parts.some((value) => value > 0.01)).length;

      go(0.2);
      await settle(0);
      let running = true;
      let together = 0;
      const sample = () => {
        if (count() > 1) together += 1;
        if (running) requestAnimationFrame(sample);
      };
      sample();
      const stops: { run: number; opacities: number[][] }[] = [];
      for (const [run, there] of places) {
        go(run);
        await settle(there);
        stops.push({ run, opacities: shown() });
      }
      for (const [run, rest] of passes) {
        go(run);
        await sleep(rest);
      }
      running = false;
      return { pinned: getComputedStyle(stage).position, stops, together };
    }, asked);
  }

  test('shows one step alone at every stop, forward and back', async ({ page }) => {
    // Around the two borders, then back.
    const places = [
      [0.2, 0],
      [0.4, 0],
      [0.41, 1],
      [0.69, 1],
      [0.7, 2],
      [1, 2],
      [0.69, 1],
      [0.4, 0],
    ] as const;
    const seen = await runThrough(page, { places, passes: [] });

    expect(seen.pinned).toBe('sticky');
    expect(seen.stops).toEqual(
      places.map(([run, there]) => ({
        run,
        opacities: [0, 1, 2].map((step) => (step === there ? [1, 1] : [0, 0])),
      })),
    );
    expect(seen.together).toBe(0);
  });

  test('never shows two steps together in quick passes', async ({ page }) => {
    const passes = [16, 60, 130].flatMap((rest) =>
      [0.2, 0.55, 0.9, 0.2, 0.42, 0.39].map((run) => [run, rest] as const),
    );
    const seen = await runThrough(page, { places: [], passes });

    expect(seen.pinned).toBe('sticky');
    expect(seen.together).toBe(0);
  });

  test('brings the step a question of the first screen goes to, alone and with the focus', async ({
    page,
  }) => {
    // The box types one question after another; the third is the first that a step answers. Each letter waits
    // for the page to be painted, so a low window and timers ten times as fast bring it there soon.
    const screen = page.viewportSize()!;
    await page.setViewportSize({ width: screen.width, height: 200 });
    await page.addInitScript(() => {
      const wait = window.setTimeout.bind(window);
      window.setTimeout = ((run: () => void, ms = 0) =>
        wait(run, ms / 10)) as typeof window.setTimeout;
    });
    await page.goto('/iframe.html?id=landing-page--default&viewMode=story');
    await expect(page.locator('[data-film-step]')).toHaveCount(3);
    const { question } = heroAsk.items[2];
    // The focus holds the question, so the page itself gives it the moment the question is there.
    await page.evaluate(async (asked) => {
      const box = () =>
        [...document.querySelectorAll('button')].find((button) =>
          button.textContent.includes(asked),
        );
      while (!box()) await new Promise((done) => requestAnimationFrame(done));
      box()!.focus();
    }, question);
    await page.setViewportSize(screen);
    await expect(page.getByRole('button', { name: question })).toBeFocused();
    await page.keyboard.press('Enter');

    const step = page.locator('[data-film-step]').first();
    await expect(step).toBeFocused();
    await expect(step).toHaveAttribute('data-film-step', 'here');
    await expect(step.locator('.film-words')).toHaveCSS('opacity', '1');
    await expect(step.locator('.film-words')).toBeInViewport({ ratio: 1 });
    for (const other of [1, 2]) {
      const words = page.locator('[data-film-step]').nth(other).locator('.film-words');
      await expect(words).toHaveCSS('opacity', '0');
    }
  });

  test('leaves the cards apart where the keyboard finds their button, at any window height', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'the cards lie side by side on a wide window only');
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.goto('/iframe.html?id=landing-page--default&viewMode=story');
    const part = page.locator('[data-film="items"]');
    await expect(part.getByRole('button', { name: pairSheets.join })).toBeAttached();

    // The page stops at whole pixels, so the place is a hair before or past its share of the stage.
    for (const height of [760, 766]) {
      await page.setViewportSize({ width: 1280, height });
      const at = await part.evaluate(async (element) => {
        const button = element.querySelector('button')!;
        const stage = element.querySelector('[data-film-stage]')!;
        const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
        button.blur();
        const top = element.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: top - 100, behavior: 'instant' });
        await sleep(600);
        button.focus();
        await sleep(600);
        return -element.getBoundingClientRect().top / (element.clientHeight - stage.clientHeight);
      });
      expect(at).toBeCloseTo(0.6, 2);
      await expect(part.locator('[data-film-stage] button').first()).toHaveText(pairSheets.join);
    }
  });
});
