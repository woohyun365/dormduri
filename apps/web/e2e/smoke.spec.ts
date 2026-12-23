import { expect, test } from '@playwright/test';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { findEmailCopy } from '@/screens/auth/model/findEmailCopy';
import { loginCopy } from '@/screens/auth/model/loginCopy';
import { passwordResetEmailCopy } from '@/screens/auth/model/passwordResetCopy';
import { signupEmailCopy } from '@/screens/auth/model/signupCopy';
import { serviceIndependentNotice } from '@/screens/ui/model/serviceNotices';

test.describe('Web smoke', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const originalFetch = window.fetch.bind(window);

      window.fetch = (input, init) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.includes('/api/auth/session/resolve')) {
          return Promise.resolve(
            new Response(JSON.stringify({ status: 'unauthenticated' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }

        return originalFetch(input, init);
      };
    });

    await page.route('**/api/auth/session/resolve', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'unauthenticated' }),
      });
    });
  });

  test('비로그인 사용자가 공개 랜딩을 볼 수 있다', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('#hero');

    await expect(hero.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(hero.locator('a[href="/signup"]')).toBeVisible();
    await expect(hero.getByText('돔두리는 학교 공식 서비스가 아닙니다.')).toBeVisible();
  });

  test('로그인 화면의 핵심 폼 컨트롤을 렌더링한다', async ({ page }) => {
    await page.goto('/login');

    await expect(
      page.getByRole('heading', { level: 1, name: loginCopy.title, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: loginCopy.emailLabel, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: loginCopy.passwordLabel, exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('checkbox', { name: loginCopy.keepSignedIn })).toBeVisible();
    await expect(page.getByRole('button', { name: loginCopy.submit, exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: loginCopy.findPassword })).toHaveAttribute(
      'href',
      '/password-reset',
    );
    await expect(page.getByRole('link', { name: loginCopy.signup })).toHaveAttribute(
      'href',
      '/signup',
    );
    await expect(page.getByText(serviceIndependentNotice)).toBeVisible();
  });

  // The first HTML stays as the server sent it, as on a slow network before the script arrives.
  test.describe('script가 붙기 전 로그인 화면', () => {
    test.use({ javaScriptEnabled: false });

    test('입력과 제출을 받지 않아 비밀번호가 주소에 남지 않는다', async ({ page }) => {
      await page.goto('/login');
      await expect(
        page.getByRole('heading', { level: 1, name: loginCopy.title, exact: true }),
      ).toBeVisible();

      const password = page.locator('input[name="password"]');
      const box = await password.boundingBox();
      if (!box) throw new Error('password field has no box');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.keyboard.type('typed-before-script');
      await page.keyboard.press('Enter');

      await expect(password).toHaveValue('');
      await expect(page).toHaveURL('/login');
    });
  });

  test('회원가입 화면의 이메일 인증 시작점을 렌더링한다', async ({ page }) => {
    await page.goto('/signup');

    await expect(
      page.getByRole('heading', { level: 1, name: signupEmailCopy.title, exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: emailCodeCopy.emailLabel })).toBeEditable();
    await expect(page.getByRole('button', { name: emailCodeCopy.request })).toBeVisible();
    await expect(
      page.getByRole('link', { name: signupEmailCopy.existingAccount.login }),
    ).toHaveAttribute('href', '/login');
    await expect(
      page.getByRole('link', { name: signupEmailCopy.existingAccount.reset }),
    ).toHaveAttribute('href', '/password-reset');
    await expect(page.getByText(serviceIndependentNotice)).toBeVisible();
  });

  test('비밀번호 재설정 화면의 이메일 인증 시작점을 렌더링한다', async ({ page }) => {
    await page.goto('/password-reset');

    await expect(
      page.getByRole('heading', { level: 1, name: passwordResetEmailCopy.title, exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: emailCodeCopy.emailLabel })).toBeEditable();
    await expect(page.getByRole('button', { name: emailCodeCopy.request })).toBeVisible();
    await expect(
      page.getByRole('link', { name: passwordResetEmailCopy.backToLogin }),
    ).toHaveAttribute('href', '/login');
    await expect(page.getByRole('link', { name: passwordResetEmailCopy.signup })).toHaveAttribute(
      'href',
      '/signup',
    );
  });

  test('이메일 찾기 화면을 로그인 없이 렌더링한다', async ({ page }) => {
    await page.goto('/find-email');

    await expect(
      page.getByRole('heading', { level: 1, name: findEmailCopy.title, exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: findEmailCopy.label })).toBeEditable();
    await expect(page.getByRole('button', { name: emailCodeCopy.request })).toBeVisible();
    await expect(page.getByRole('link', { name: findEmailCopy.faq })).toHaveAttribute(
      'href',
      '/support/faq',
    );
  });

  // A phone browser paints the html and body background behind its bars and when the page is pulled past its end.
  for (const path of ['/login', '/signup', '/password-reset', '/find-email']) {
    test(`${path}는 밝게·어둡게를 바꿔도 화면 밖 배경이 화면 배경과 같다`, async ({ page }) => {
      const backgrounds = () =>
        page.evaluate(() =>
          [document.querySelector('[data-palette]')!, document.documentElement, document.body].map(
            (element) => getComputedStyle(element).backgroundColor,
          ),
        );
      const settled = async () => {
        await expect.poll(async () => new Set(await backgrounds()).size).toBe(1);
        return (await backgrounds())[0];
      };
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.goto(path);
      const dark = await settled();

      await page.emulateMedia({ colorScheme: 'light' });
      await expect.poll(async () => (await backgrounds())[0]).not.toBe(dark);
      await settled();
    });
  }

  for (const protectedPath of ['/main', '/account']) {
    test(`비로그인 사용자의 보호 라우트 ${protectedPath} 접근은 돌아올 화면을 next에 담아 로그인으로 리다이렉트한다`, async ({
      page,
    }) => {
      await page.goto(protectedPath);

      await expect(page).toHaveURL(
        `/login?${new URLSearchParams({ next: protectedPath }).toString()}`,
      );
      await expect(
        page.getByRole('heading', { level: 1, name: loginCopy.title, exact: true }),
      ).toBeVisible();
    });
  }
});
