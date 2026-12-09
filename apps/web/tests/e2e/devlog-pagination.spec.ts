import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('owner can reach and withdraw an older published log', async ({ page, context, request, browser }) => {
  const headers = { Origin: 'http://127.0.0.1:3100' };
  const fixture = 'http://127.0.0.1:54329/__test';
  await request.post(`${fixture}/reset`);
  expect((await context.request.post('/api/auth/login', { headers, data: {
    email: 'a@example.test', password: 'simulation-password',
  } })).ok()).toBeTruthy();
  const created = await context.request.post('/api/v1/projects', { headers, data: {
    request_id: randomUUID(), name: 'Long history', description: '', genre: '', visibility: 'public', status: 'developing',
    overview_consent_version: 'development-overview-v1',
  } });
  expect(created.status()).toBe(201);
  const { project: { id } } = await created.json();
  expect((await request.post(`${fixture}/long-devlogs`, { data: { id } })).ok()).toBeTruthy();
  const list = (cursor: string) => context.request.get(`/api/v1/projects/${id}/devlogs?cursor=${encodeURIComponent(cursor)}`);
  for (const time of ['2026-02-30T00:00:00Z', '2025-02-29T00:00:00Z', '2026-13-01T00:00:00Z',
    '2026-01-00T00:00:00Z', '2026-02-01T25:00:00Z', '2026-02-01 00:00:00Z', '2026-02-01T00:00:00.1234567Z',
    '2024-02-29T00:00:00+16:00', '2024-02-29T00:00:00-16:00', '2024-02-29T00:00:00+15:60',
    '2024-02-29T00:00:00+1:00', '2024-02-29T00:00:00+0500']) {
    const invalid = await list(`${time}/${id}`);
    expect(invalid.status(), time).toBe(400);
    expect((await invalid.json()).error.code).toBe('CURSOR');
  }
  for (const offset of ['Z', '+00:00', '+05:30', '-03:30', '+15:59', '-15:59']) {
    const valid = await list(`2024-02-29T00:00:00.123456${offset}/${id}`);
    expect(valid.status(), offset).toBe(200);
  }
  expect((await list('2026-02-01T00:00:00Z/not-a-uuid')).status()).toBe(400);
  const firstPage = await (await context.request.get(`/api/v1/projects/${id}/devlogs`)).json();
  const tied = firstPage.devlogs.filter((log: { title: string }) => log.title.startsWith('Published '));
  expect(tied).toHaveLength(49);
  const tiePage = await list(`${tied[0].published_at}/${tied[0].id}`);
  expect(tiePage.ok()).toBeTruthy();
  expect((await tiePage.json()).devlogs.slice(0, 48)).toEqual(tied.slice(1));
  await page.goto(`/projects/${id}?section=devlogs`);
  const panel = page.getByRole('tabpanel', { name: '개발 일지' });
  await expect(panel.getByRole('heading', { name: 'Recently published old draft' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Oldest published log' })).toHaveCount(0);
  const nextLink = panel.getByRole('link', { name: '다음 공개 일지' });
  const nextCursor = new URL((await nextLink.getAttribute('href'))!, page.url()).searchParams.get('published')!;
  expect(nextCursor).toMatch(/^2026-02-01T00:00:00\.123456\+00:00\//);
  await nextLink.click();
  const firstLink = panel.getByRole('link', { name: '첫 공개 일지 페이지', exact: true });
  await firstLink.click();
  await expect(page).not.toHaveURL(/published=/);
  await expect(panel.getByRole('heading', { name: 'Recently published old draft' })).toBeVisible();
  await nextLink.click();
  const entry = panel.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Oldest published log' }) });
  const beforeResponse = await context.request.get(`/api/v1/projects/${id}/devlogs?cursor=${encodeURIComponent(nextCursor)}`);
  expect(beforeResponse.ok()).toBeTruthy();
  const before = await beforeResponse.json();
  expect(before.devlogs).toHaveLength(1);
  const oldest = before.devlogs[0].id;
  await entry.getByRole('button', { name: '일지 공개 해제' }).click();
  await expect(panel.getByRole('button', { name: '일지 공개 해제' })).toHaveCount(0);
  const visitor = await browser.newContext({ baseURL: 'http://127.0.0.1:3100' });
  try {
    const response = await visitor.request.get(`http://127.0.0.1:3100/api/v1/projects/${id}/devlogs`);
    expect(response.ok()).toBeTruthy();
    const next = `/api/v1/projects/${id}/devlogs?cursor=${encodeURIComponent(nextCursor)}`;
    const comments = `/api/v1/projects/${id}/community?devlog=${oldest}`;
    expect((await visitor.request.get(next)).ok()).toBeTruthy();
    expect((await (await visitor.request.get(next)).json()).devlogs).toEqual([]);
    expect((await visitor.request.get(comments)).status()).toBe(404);
    expect((await visitor.request.post('/api/auth/login', { headers, data: {
      email: 'b@example.test', password: 'simulation-password',
    } })).ok()).toBeTruthy();
    expect((await visitor.request.get(comments)).status()).toBe(404);
    expect((await visitor.request.get(`/api/v1/projects/${id}/devlogs?state=draft`)).status()).toBe(404);
  } finally { await visitor.close(); }
});

test('closed comment disclosures make no initial comment RPCs for 0, 1 or 50 logs', async ({ page, request }) => {
  const fixture = 'http://127.0.0.1:54329/__test';
  await request.post(`${fixture}/reset`);
  const id = randomUUID();
  await request.post(`${fixture}/gallery`, { data: { projects: [{ id, name: 'Comment counts', visibility: 'public',
    owner_id: '11111111-1111-4111-8111-111111111111', created_at: '2026-01-01T00:00:00Z' }] } });
  const count = async () => (await (await request.get(`${fixture}/community-reads`)).json()).count;
  for (const size of [0, 1, 50]) {
    await request.post(`${fixture}/long-devlogs`, { data: { id, count: size } });
    await page.goto(`/projects/${id}`);
    await expect(page.getByText('댓글 보기', { exact: true })).toHaveCount(size);
    expect(await count()).toBe(0);
  }
  const first = page.getByText('댓글 보기', { exact: true }).first();
  await page.route('**/community?devlog=*', route => route.fulfill({ status: 503 }), { times: 1 });
  await first.click();
  await expect(page.getByText('댓글을 불러오지 못했습니다.')).toBeVisible();
  expect(await count()).toBe(0);
  await page.getByRole('button', { name: '댓글 다시 불러오기' }).click();
  await expect(page.getByText('등록된 댓글이 없습니다.')).toBeVisible();
  await first.click();
  await first.click();
  await expect(page.getByText('등록된 댓글이 없습니다.')).toBeVisible();
  expect(await count()).toBe(1);
});
