import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('auth outage and connection failures preserve the session and draft; invalid sessions require login', async ({ page, request }) => {
  test.setTimeout(90_000);
  const fixture = 'http://127.0.0.1:54329/__test';
  const headers = { Origin: 'http://127.0.0.1:3100' };
  await request.post(`${fixture}/reset`);
  expect((await page.request.post('/api/auth/login', { headers, data: {
    email: 'a@example.test', password: 'simulation-password',
  } })).ok()).toBeTruthy();
  const created = await page.request.post('/api/v1/projects', { headers, data: {
    request_id: randomUUID(), name: 'Protected project', description: '', genre: '', status: 'planning', visibility: 'private',
  } });
  expect(created.status()).toBe(201);
  const { project: { id } } = await created.json();
  const api = `/api/v1/projects/${id}`;
  await page.goto(`/projects/${id}?section=devlogs`);
  await page.getByText('새 개발 일지 작성', { exact: true }).click();
  await page.getByLabel('일지 제목').fill('보존할 제목');
  await page.getByLabel('일지 내용').fill('보존할 내용');

  for (const [failure, code] of [['service', 'AUTH_UNAVAILABLE'], ['network', 'AUTH_CONNECTION']]) {
    await request.post(`${fixture}/auth-failure`, { data: { failure } });
    const result = await page.request.get(api);
    expect(result.status()).toBe(503);
    expect((await result.json()).error.code).toBe(code);
    const save = page.waitForResponse(response => response.url().endsWith('/devlogs') && response.request().method() === 'POST');
    await page.getByRole('button', { name: '비공개 초안 저장' }).click();
    expect((await save).status()).toBe(503);
    await expect(page.getByRole('tabpanel', { name: '개발 일지' }).getByRole('alert')).toContainText('인증 서비스');
    await expect(page.getByLabel('일지 내용')).toHaveValue('보존할 내용');
    await expect(page.getByRole('link', { name: '새 탭에서 로그인' })).toHaveCount(0);
    const check = await page.context().newPage();
    await check.goto(`/projects/${id}`);
    await expect(check.getByText(/인증 서비스/)).toBeVisible();
    await expect(check.getByRole('tablist', { name: '프로젝트 관리' })).toHaveCount(0);
    await check.goto('/');
    await expect(check.getByText('로그인 상태 확인 지연')).toBeVisible();
    await check.close();
  }
  await request.post(`${fixture}/auth-failure`, { data: {} });
  expect((await page.request.get(api)).ok()).toBeTruthy();
  await request.post(`${fixture}/auth-failure`, { data: { failure: 'invalid' } });
  expect((await page.request.get(api)).status()).toBe(401);
  await page.getByRole('button', { name: '비공개 초안 저장' }).click();
  await expect(page.getByRole('link', { name: '새 탭에서 로그인' })).toBeVisible();
  await expect(page.getByLabel('일지 제목')).toHaveValue('보존할 제목');
});
