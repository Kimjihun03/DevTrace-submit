import { expect, test } from '@playwright/test';
import sharp from 'sharp';

const origin = 'http://127.0.0.1:3100';
const backend = 'http://127.0.0.1:54329';
const headers = { Origin: origin };
const raster = { create: { width: 96, height: 54, channels: 3 as const, background: '#a6edbb' } };

test('optional cover upload retries, replaces, follows visibility and falls back on a failed load', async ({ page, request, browser }) => {
  await request.post(`${backend}/__test/reset`);
  expect((await page.request.post('/api/auth/login', { headers, data: {
    email: 'a@example.test', password: 'simulation-password',
  } })).ok()).toBeTruthy();
  const png = await sharp(raster).png().toBuffer();
  const jpg = await sharp(raster).jpeg().toBuffer();
  await page.goto('/projects/new');
  await page.getByLabel('프로젝트 이름', { exact: true }).fill('대표 이미지 검증');
  await page.locator('input[type=file]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByRole('img', { name: '선택한 대표 이미지 미리보기' })).toBeVisible();
  await request.post(`${backend}/__test/fail-cover`, { data: { stage: 'upload' } });
  await page.getByRole('button', { name: '프로젝트 등록', exact: true }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('프로젝트를 등록했습니다.');
  await page.getByRole('button', { name: '이미지 다시 등록' }).click();
  await expect(page).toHaveURL(/\/projects\/[\da-f-]{36}$/);
  const projectPath = new URL(page.url()).pathname;
  const id = projectPath.split('/').at(-1);
  const api = `/api/v1/projects/${id}`;
  const cover = `${api}/cover`;
  const project = await (await page.request.get(api)).json();
  const previous = project.project.cover_path;
  expect(previous).toMatch(new RegExp(`^${id}/.+[.]webp$`));
  const uploadHeaders = { ...headers, 'Content-Type': 'image/png', 'X-Image-Extension': 'png' };
  const oversized = await page.request.put(cover, { headers: uploadHeaders, data: Buffer.alloc(4_194_305) });
  expect(oversized.status()).toBe(413);
  await request.post(`${backend}/__test/fail-cover`, { data: { stage: 'limit' } });
  const blocked = await page.request.put(cover, { headers: uploadHeaders, data: Buffer.from('invalid image') });
  expect(blocked.status()).toBe(429);
  await request.post(`${backend}/__test/fail-cover`, { data: {} });
  expect((await (await page.request.get(api)).json()).project.cover_path).toBe(previous);
  expect((await request.get(cover)).status()).toBe(404);
  expect((await request.delete(cover, { headers })).status()).toBe(401);

  await page.getByRole('tab', { name: '프로젝트 설정' }).click();
  await expect(page.getByRole('img', { name: '등록된 대표 이미지' })).toBeVisible();
  const transfer = await page.evaluateHandle(buffer => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(buffer)], 'replacement.jpg', { type: 'image/jpeg' }));
    return data;
  }, [...jpg]);
  await page.locator('.cover-drop').dispatchEvent('drop', { dataTransfer: transfer });
  await transfer.dispose();
  await expect(page.getByText('replacement.jpg', { exact: true })).toBeVisible();
  await request.post(`${backend}/__test/fail-cover`, { data: { stage: 'attach' } });
  await page.getByRole('button', { name: '이미지 교체' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('이미지 설정을 저장하지 못했습니다.');
  expect((await (await page.request.get(api)).json()).project.cover_path).toBe(previous);
  await page.getByRole('button', { name: '이미지 교체' }).click();
  await expect(page.getByText('대표 이미지를 저장했습니다.')).toBeVisible();
  const updated = (await (await page.request.get(api)).json()).project.cover_path;
  expect(updated).not.toBe(previous);
  const forged = await page.request.put(cover, {
    headers: { ...headers, 'Content-Type': 'image/jpeg', 'X-Image-Extension': 'jpg' }, data: png,
  });
  expect(forged.status()).toBe(415);
  await page.goto('/projects');
  await expect(page.locator('.project-list-cover img')).toHaveAttribute('src', /cover\?v=/);
  await expect.poll(() => page.locator('.project-list-cover img').evaluate(image => (image as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await page.route(url => url.pathname === cover, route => route.abort());
  await page.reload();
  await expect(page.locator('.project-list-cover')).toHaveAttribute('data-cover', 'default');
  await page.unroute(url => url.pathname === cover);
  expect((await page.request.patch(api, { headers, data: { visibility: 'public', overview_consent_version: 'development-overview-v1' } })).ok()).toBeTruthy();

  const visitor = await browser.newContext({ baseURL: origin, viewport: page.viewportSize()! });
  try {
    const publicPage = await visitor.newPage();
    await publicPage.goto('/explore');
    await expect(publicPage.locator('.explore-cover img')).toHaveAttribute('src', /cover\?v=/);
    await expect.poll(() => publicPage.locator('.explore-cover img').evaluate(image => (image as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await publicPage.getByRole('link', { name: '대표 이미지 검증' }).click();
    await expect(publicPage).toHaveURL(projectPath);
    await expect.poll(() => publicPage.locator('.project-cover img').evaluate(image => (image as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    expect(await publicPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await publicPage.route(url => url.pathname === cover, route => route.abort());
    await publicPage.reload();
    await expect(publicPage.getByText('기본 커버', { exact: true })).toBeVisible();
    await publicPage.goto('/explore');
    await expect(publicPage.locator('.explore-cover')).toHaveAttribute('data-cover', 'default');
    expect((await visitor.request.post('/api/auth/login', { headers, data: {
      email: 'b@example.test', password: 'simulation-password',
    } })).ok()).toBeTruthy();
    expect((await visitor.request.delete(cover, { headers })).status()).toBe(404);
  } finally { await visitor.close(); }
  await request.post(`${backend}/__test/fail-cover`, { data: { stage: 'withdraw' } });
  expect((await request.get(cover)).status()).toBe(404);
  expect((await page.request.patch(api, { headers, data: { visibility: 'private' } })).ok()).toBeTruthy();
  expect((await request.get(cover)).status()).toBe(404);
  expect((await page.request.delete(cover, { headers })).ok()).toBeTruthy();
  expect((await page.request.get(cover)).status()).toBe(404);
});

test('registration resumes at the same project after cover upload returns 401', async ({ page, request }) => {
  await request.post(`${backend}/__test/reset`);
  const credentials = { email: 'a@example.test', password: 'simulation-password' };
  expect((await page.request.post('/api/auth/login', { headers, data: credentials })).ok()).toBeTruthy();
  const png = await sharp(raster).png().toBuffer();
  await page.goto('/projects/new');
  await page.getByLabel('프로젝트 이름', { exact: true }).fill('세션 복귀 프로젝트');
  await page.locator('input[type=file]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png });
  await page.route('**/api/v1/projects/*/cover', async route => {
    await request.post(`${backend}/__test/revoke`);
    await route.continue();
  }, { times: 1 });
  const upload = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith('/cover'));
  await page.getByRole('button', { name: '프로젝트 등록', exact: true }).click();
  const failed = await upload;
  expect(failed.status()).toBe(401);
  const id = new URL(failed.url()).pathname.split('/').at(-2);
  await expect(page.getByText('로그인 세션이 만료되었습니다.')).toBeVisible();
  const popup = page.waitForEvent('popup');
  await page.getByRole('link', { name: '새 탭에서 로그인' }).click();
  const login = await popup;
  await login.getByLabel('이메일').fill(credentials.email);
  await login.getByLabel('비밀번호', { exact: true }).fill(credentials.password);
  await login.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(login).toHaveURL(`/projects/${id}?section=settings`);
  await login.locator('input[type=file]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png });
  await login.getByRole('button', { name: '이미지 등록' }).click();
  await expect(login.getByText('대표 이미지를 저장했습니다.')).toBeVisible();
  const list = await (await login.request.get('/api/v1/projects?scope=mine')).json();
  expect(list.projects.map((project: { id: string }) => project.id)).toEqual([id]);
});
