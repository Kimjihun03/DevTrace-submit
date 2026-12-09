import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('a simulation marks today in the owner and public demo calendars', async ({ page, context, request }) => {
  const headers = { Origin: 'http://127.0.0.1:3100' };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format();
  await request.post('http://127.0.0.1:54329/__test/reset');
  expect((await context.request.post('/api/auth/login', { headers, data: {
    email: 'a@example.test', password: 'simulation-password',
  } })).ok()).toBeTruthy();
  const creation = await context.request.post('/api/v1/demo', { headers, data: { request_id: randomUUID() } });
  expect(creation.status()).toBe(201);
  const { project: { id } } = await creation.json();
  await page.goto(`/projects/${id}`);
  const date = `li:has(time[datetime="${today}"])`;
  const ownerCalendar = page.getByRole('list', { name: '최근 30일 시뮬레이션 활동', exact: true });
  await expect(ownerCalendar.getByRole('listitem')).toHaveCount(30);
  await expect(ownerCalendar.locator(date)).toHaveAttribute('data-active', 'false');
  await page.getByText('전체 기록 보기', { exact: true }).click();
  await page.getByRole('button', { name: '스크립트 변경 시뮬레이션' }).click();
  await expect(ownerCalendar.locator(date)).toHaveAttribute('data-active', 'true');

  const visitorContext = await context.browser()!.newContext({ baseURL: headers.Origin });
  try {
    const visitor = await visitorContext.newPage();
    expect((await visitor.goto(`/projects/${id}`))?.status()).toBe(404);
    await page.getByRole('tab', { name: '프로젝트 설정' }).click();
    await page.getByRole('checkbox', { name: '기본 개발 현황 자동 공개에 동의합니다.' }).check();
    await page.getByRole('button', { name: '프로젝트 공개', exact: true }).click();
    await expect(page.getByRole('link', { name: '공개 페이지 보기' })).toBeVisible();
    expect((await visitor.goto(`/projects/${id}`))?.status()).toBe(200);
    const publicCalendar = visitor.getByRole('list', { name: '최근 30일 시뮬레이션 활동 달력, 한국 시간' });
    await expect(publicCalendar.locator(date)).toHaveAttribute('data-active', 'true');
    await expect(visitor.getByRole('button', { name: '스크립트 변경 시뮬레이션' })).toHaveCount(0);
    const original = await (await visitorContext.request.get(`/api/v1/projects/${id}/development-overview`)).json();
    expect(original.overview.activity_days).toBe(0);
  } finally {
    await visitorContext.close();
  }
});
