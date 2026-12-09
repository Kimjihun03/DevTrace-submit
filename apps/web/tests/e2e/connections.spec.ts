import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const origin = 'http://127.0.0.1:3100';
const headers = { Origin: origin };

test('only the owner manages Unity credentials and sees each issued token once', async ({ page, context, request }) => {
  await request.post('http://127.0.0.1:54329/__test/reset');
  const login = (api: typeof request, account: string) => api.post('/api/auth/login', { headers, data: { email: `${account}@example.test`, password: 'simulation-password' } });
  expect((await login(context.request, 'a')).status()).toBe(200);
  const project = await context.request.post('/api/v1/projects', { headers, data: { request_id: randomUUID(), name: '공개 테스트', description: '', genre: '', status: 'planning', visibility: 'public', overview_consent_version: 'development-overview-v1' } });
  expect(project.status()).toBe(201);
  const { id } = (await project.json()).project;
  const path = `/api/v1/projects/${id}/connections`;
  expect((await request.get(path)).status()).toBe(401);
  expect((await login(request, 'b')).status()).toBe(200);
  expect((await request.get(path)).status()).toBe(404);
  expect((await request.post(path, { headers, data: { request_id: randomUUID() } })).status()).toBe(404);
  expect((await context.request.post(path, { data: { request_id: randomUUID() } })).status()).toBe(403);
  expect((await context.request.post(path, { headers, data: { request_id: randomUUID(), tool: 'demo' } })).status()).toBe(400);

  await page.goto(`/projects/${id}`);
  await page.getByRole('tab', { name: '도구 연동' }).click();
  const issueResponse = page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Unity 토큰 발급' }).click();
  const issued = await issueResponse;
  expect(issued.status()).toBe(201);
  expect(issued.headers()['cache-control']).toContain('no-store');
  const issue = await issued.json();
  expect(/^dt_unity_[A-Za-z0-9_-]{43}$/.test(issue.token)).toBe(true);
  await expect(page.getByLabel('새 Unity 연동 토큰')).toBeVisible();
  await page.getByRole('tab', { name: '개요' }).click();
  await page.getByRole('tab', { name: '도구 연동' }).click();
  await expect(page.getByLabel('새 Unity 연동 토큰')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('새 Unity 연동 토큰')).toHaveCount(0);
  const listed = await (await context.request.get(path)).json();
  expect(listed.connections).toHaveLength(1);
  expect(Object.keys(listed.connections[0]).sort()).toEqual(['created_at', 'expires_at', 'id', 'revoked_at', 'tool']);
  const old = `${path}/${issue.connection.id}`;
  expect((await request.delete(old, { headers })).status()).toBe(404);

  const data = { request_id: randomUUID() };
  const attempts = await Promise.all([context.request.post(`${old}/rotate`, { headers, data }), context.request.post(`${old}/rotate`, { headers, data })]);
  expect(attempts.map(r => r.status()).sort()).toEqual([201, 409]);
  const rotated = await attempts.find(r => r.status() === 201)!.json();
  expect(rotated.connection.id).not.toBe(issue.connection.id);
  expect(rotated.token !== issue.token).toBe(true);
  const target = `${path}/${rotated.connection.id}`;
  expect((await context.request.delete(target, { headers })).status()).toBe(204);
  expect((await context.request.delete(target, { headers })).status()).toBe(204);
  const after = await (await context.request.get(path)).json();
  expect(after.connections.every((c: { revoked_at: string | null }) => c.revoked_at)).toBe(true);
});
