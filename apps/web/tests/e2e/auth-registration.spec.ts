import { expect, test } from '@playwright/test';
import sharp from 'sharp';

const backend = 'http://127.0.0.1:54329';
const headers = { Origin: 'http://127.0.0.1:3100' };

test.beforeEach(async ({ request }) => {
  await request.post(`${backend}/__test/reset`);
});

test('password controls, confirmation and email guidance are keyboard accessible', async ({ page }, info) => {
  await page.goto('/auth/login');
  const login = page.getByRole('main');
  await expect(login.getByRole('link', { name: '메인 페이지로 돌아가기' })).toHaveAttribute('href', '/');
  const password = login.getByLabel('비밀번호', { exact: true });
  await password.fill('simulation-password');
  await password.press('Tab');
  const visibility = login.getByRole('button', { name: '비밀번호 표시' });
  await expect(visibility).toBeFocused();
  await expect(visibility).toHaveCSS('outline-style', 'solid');
  await visibility.press('Space');
  await expect(password).toHaveAttribute('type', 'text');
  await expect(visibility).toHaveAttribute('aria-pressed', 'true');
  await visibility.press('Space');
  await expect(password).toHaveAttribute('type', 'password');
  await password.clear();
  await page.screenshot({ path: info.outputPath('login.png'), fullPage: true, animations: 'disabled' });
  await login.getByRole('link', { name: '회원가입', exact: true }).click();
  const signup = page.getByRole('main');
  await expect(signup.getByRole('heading', { name: '개발의 시작을 함께하세요.' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('signup.png'), fullPage: true, animations: 'disabled' });
  await signup.getByLabel('이메일', { exact: true }).fill('new@example.test');
  await signup.getByLabel('비밀번호', { exact: true }).fill('simulation-password');
  const confirmation = signup.getByLabel('비밀번호 확인', { exact: true });
  await confirmation.fill('simulation-password-other');
  await expect(confirmation).toHaveAttribute('aria-invalid', 'true');
  await expect(signup.getByRole('alert')).toContainText('비밀번호가 일치하지 않습니다.');
  let requests = 0;
  page.on('request', req => { if (req.url().endsWith('/api/auth/signup')) requests += 1; });
  await confirmation.press('Enter');
  expect(requests).toBe(0);
  await confirmation.fill('simulation-password');
  await confirmation.press('Enter');
  await expect(signup.getByRole('status')).toContainText('인증 메일');
  expect(requests).toBe(1);
  await page.screenshot({ path: info.outputPath('email-confirmation.png'), fullPage: true, animations: 'disabled' });
});

test('login reports in-flight and network failure states without losing input', async ({ page }) => {
  await page.goto('/auth/login');
  const main = page.getByRole('main');
  const email = main.getByLabel('이메일', { exact: true });
  const password = main.getByLabel('비밀번호', { exact: true });
  await email.fill('a@example.test');
  await password.fill('simulation-password');
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/auth/login', async route => { await pending; await route.abort(); }, { times: 1 });
  try {
    await password.press('Enter');
    await expect(main.getByRole('button', { name: '처리 중…' })).toBeDisabled();
    await expect(main.getByRole('status')).toContainText('로그인 중');
  } finally { release(); }
  await expect(main.getByRole('alert')).toContainText('연결을 확인한 후 다시 시도해 주세요.');
  await expect(email).toHaveValue('a@example.test');
  await expect(password).toHaveValue('simulation-password');
  await password.press('Enter');
  await expect(page).toHaveURL('/projects');
});

test('registration has private defaults, optional cover and preserves progress after a link failure', async ({ page }, info) => {
  expect((await page.request.post('/api/auth/login', {
    headers, data: { email: 'a@example.test', password: 'simulation-password' },
  })).ok()).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && new URL(page.url()).pathname === '/projects/new' &&
      !(message.text().includes('503') && message.location().url.endsWith('/play-link'))) errors.push(message.text());
  });
  await page.goto('/projects/new');
  const main = page.getByRole('main');
  const submit = main.getByRole('button', { name: '프로젝트 등록', exact: true });
  await expect(main.getByRole('radio', { name: /비공개 프로젝트/ })).toBeChecked();
  await expect(submit).toBeDisabled();
  await expect(main.getByText('프로젝트 이름을 입력하면 등록할 수 있습니다.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(await main.locator('form').evaluate(form => getComputedStyle(form.parentElement!).animationName)).toBe('none');
  await page.screenshot({ path: info.outputPath('registration-private.png'), fullPage: true });
  const input = main.getByLabel('프로젝트 이름', { exact: true });
  await input.fill('등록 검증 게임');
  await main.getByRole('radio', { name: /^공개 프로젝트/ }).check();
  const consent = main.getByRole('checkbox', { name: '기본 개발 현황 자동 공개에 동의합니다.' });
  await expect(consent).not.toBeChecked();
  await expect(submit).toBeDisabled();
  await consent.check();
  const png = await sharp({ create: { width: 96, height: 54, channels: 3, background: '#a6edbb' } }).png().toBuffer();
  await main.locator('input[type=file]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png });
  await expect(main.getByRole('img', {name: '선택한 대표 이미지 미리보기'})).toBeVisible();
  await main.getByRole('button', { name: '이미지 제거' }).click();
  await expect(main.getByRole('img', { name: '선택한 대표 이미지 미리보기' })).toHaveCount(0);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('registration.png'), fullPage: true, animations: 'disabled' });
  const link = main.getByLabel('게임플레이 링크', { exact: true });
  await link.fill('http://example.test/play');
  await expect(submit).toBeDisabled();
  await link.fill('https://example.test/play');
  let createCalls = 0;
  page.on('request', req => { if (req.method() === 'POST' && req.url().endsWith('/api/v1/projects')) createCalls += 1; });
  await page.route('**/api/v1/projects/*/play-link', route => route.fulfill({
    status: 503, json: { error: { message: '게임 링크를 저장하지 못했습니다.' } },
  }), { times: 1 });
  await main.locator('form').evaluate(form => {
    (form as HTMLFormElement).requestSubmit();
    (form as HTMLFormElement).requestSubmit();
  });
  await expect(main.getByRole('alert')).toContainText('게임 링크를 저장하지 못했습니다.');
  await expect(link).toHaveValue('https://example.test/play');
  await link.press('Enter');
  await expect(page).toHaveURL(/\/projects\/[\da-f-]{36}$/);
  expect(createCalls).toBe(1);
  const row = (await (await page.request.get(page.url().replace('/projects/', '/api/v1/projects/'))).json()).project;
  expect(row).toMatchObject({ name: '등록 검증 게임', visibility: 'public', game_url: 'https://example.test/play' });
  expect(errors).toEqual([]);
});

test('demo registration uses existing demo creation and consent before publication', async ({ page }, info) => {
  await page.request.post('/api/auth/login', { headers, data: { email: 'a@example.test', password: 'simulation-password' } });
  await page.goto('/projects/new');
  await page.getByRole('radio', { name: /DEMO 프로젝트/ }).check();
  await expect(page.getByText('DevTrace 데모', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: /^공개 프로젝트/ }).check();
  const submit = page.getByRole('button', { name: '프로젝트 등록', exact: true });
  await expect(submit).toBeDisabled();
  await page.getByRole('checkbox', { name: '기본 개발 현황 자동 공개에 동의합니다.' }).check();
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('registration-demo.png'), fullPage: true, animations: 'disabled' });
  await submit.click();
  await expect(page).toHaveURL(/\/projects\/[\da-f-]{36}$/);
  await expect(page.getByRole('tab', { name: '개요' })).toBeVisible();
  const row = (await (await page.request.get(page.url().replace('/projects/', '/api/v1/projects/'))).json()).project;
  expect(row).toMatchObject({ is_demo: true, visibility: 'public' });
});
