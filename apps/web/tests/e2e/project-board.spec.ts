import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('board confirms preview and supports public filtering and cursor navigation', async ({ page, context, request, browser }) => {
  const baseURL = 'http://127.0.0.1:3100';
  const headers = { Origin: baseURL };
  await request.post('http://127.0.0.1:54329/__test/reset');
  expect((await context.request.post('/api/auth/login', { headers, data: {
    email: 'a@example.test', password: 'simulation-password',
  } })).ok()).toBeTruthy();
  const created = await context.request.post('/api/v1/projects', { headers, data: {
    request_id: randomUUID(), name: '공개 자료 테스트', description: '', genre: '', status: 'developing',
    visibility: 'public', overview_consent_version: 'development-overview-v1',
  } });
  expect(created.status()).toBe(201);
  const { project: { id } } = await created.json();
  const endpoint = `/api/v1/projects/${id}/board`;
  const markup = '<strong data-probe="xss">글자 그대로</strong>';
  for (let number = 1; number <= 11; number++) {
    expect((await context.request.post(endpoint, { headers, data: {
      action: 'create_post', kind: 'announcement', title: `공지 ${number}`, body: '테스트 공지',
    } })).status()).toBe(201);
  }
  expect((await context.request.post(endpoint, { headers, data: {
    action: 'create_post', kind: 'technical', title: ' ', body: markup,
  } })).status()).toBe(400);
  expect((await context.request.post(endpoint, { headers, data: {
    action: 'create_post', kind: 'technical', title: '제목', body: markup, owner_id: randomUUID(),
  } })).status()).toBe(400);
  expect((await request.get(`${endpoint}?before=invalid`)).status()).toBe(400);

  const path = `/projects/${id}`;
  await page.goto(path);
  await page.getByRole('tab', { name: '커뮤니티' }).click();
  const ownerBoard = page.getByRole('region', { name: '개발자 게시글' });
  await ownerBoard.getByRole('button', { name: '새 게시글 작성' }).click();
  await page.getByLabel('게시글 제목').fill('카메라 회전 문제');
  await page.getByLabel('게시글 내용').fill(markup);
  await page.getByRole('button', { name: '미리보기' }).click();
  await expect(page.getByRole('heading', { name: '게시글 미리보기' })).toBeFocused();
  await expect(ownerBoard.locator('[data-probe]')).toHaveCount(0);
  const before = await request.get(`${endpoint}?type=technical`);
  expect((await before.json()).items).toEqual([]);
  await page.getByRole('button', { name: '게시글 공개' }).click();
  await expect(ownerBoard.getByRole('heading', { name: '카메라 회전 문제' })).toBeVisible();
  await expect(ownerBoard.getByRole('button', { name: '게시글 수정' })).toBeVisible();

  const viewport = page.viewportSize()!;
  const visitor = await browser.newContext({ baseURL, viewport });
  try {
    const publicPage = await visitor.newPage();
    const publicBoard = publicPage.getByRole('region', { name: '개발자 게시글' });
    await publicPage.goto(path);
    const tabs = publicPage.getByRole('tablist', { name: '프로젝트 콘텐츠' });
    await expect(tabs.getByRole('tab')).toHaveText(['개발 일지', '개발 현황', '커뮤니티']);
    await expect(publicBoard).toBeHidden();
    await tabs.getByRole('tab', { name: '커뮤니티' }).click();
    await expect(publicBoard.getByRole('listitem')).toHaveCount(10);
    await expect(publicBoard.getByRole('listitem').first()).toContainText('카메라 회전 문제');
    await publicBoard.getByRole('link', { name: '공지사항', exact: true }).click();
    await expect(tabs.getByRole('tab', { name: '커뮤니티' })).toHaveAttribute('aria-selected', 'true');
    await expect(publicBoard.getByRole('listitem').first()).toContainText('공지 11');
    await publicBoard.getByRole('link', { name: '다음 페이지' }).click();
    await expect(publicBoard.getByRole('listitem')).toHaveCount(1);
    await expect(publicBoard.getByRole('link', { name: '공지 1', exact: true })).toBeVisible();
    await publicBoard.getByRole('link', { name: '기술 질문', exact: true }).click();
    await publicBoard.getByRole('link', { name: '카메라 회전 문제' }).click();
    await expect(publicBoard.getByText(markup, { exact: true })).toBeVisible();
    await expect(publicBoard.locator('[data-probe]')).toHaveCount(0);
    await expect(publicBoard.getByRole('button', { name: '게시글 수정' })).toHaveCount(0);
    await expect(publicBoard.getByRole('link', { name: '로그인' })).toBeVisible();
    expect(await publicPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  } finally { await visitor.close(); }
});
