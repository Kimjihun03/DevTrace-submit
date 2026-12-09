import { expect, test } from '@playwright/test';

const backend = 'http://127.0.0.1:54329';
const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const id = (n: number) => `e8200000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const privateName = '아주 긴 이름의 비공개 테스트 프로젝트'.repeat(4);
const projects = [
  { id: id(101), owner_id: owner, name: '별빛 우체국', visibility: 'public', genre: '어드벤처',
    last_activity_at: '2026-12-08T04:00:00Z', devlogs: 8, followers: 24,
    tools: [{ tool: 'unity', connection: 'active', recent: true }, { tool: 'codex', connection: 'active', recent: false },
      { tool: 'claude_code', connection: 'expired', recent: false }] },
  { id: id(100), owner_id: owner, name: privateName, visibility: 'private', genre: '퍼즐' },
  { id: id(99), owner_id: owner, name: 'DevTrace 데모', visibility: 'public', is_demo: true },
  { id: id(102), owner_id: other, name: '다른 사용자의 비공개 프로젝트', visibility: 'private' },
  { id: id(103), owner_id: other, name: '다른 사용자의 공개 프로젝트', visibility: 'public' },
];

test.beforeEach(async ({ request, page }) => {
  await request.post(`${backend}/__test/reset`);
  expect((await page.request.post('/api/auth/login', {
    headers: { Origin: 'http://127.0.0.1:3100' },
    data: { email: 'a@example.test', password: 'simulation-password' },
  })).ok()).toBe(true);
});

test('owner cards show full statistics, tool states and both layouts without exposing other projects', async ({ page, request }, info) => {
  expect((await request.post(`${backend}/__test/my-projects`, { data: { projects } })).ok()).toBe(true);
  await page.goto('/projects');
  const stats = page.getByRole('region', { name: '프로젝트 현황' });
  const cards = page.getByRole('list', { name: '프로젝트 목록' });
  await expect(stats.getByText('3', { exact: true })).toBeVisible();
  await expect(stats.getByText('2', { exact: true })).toBeVisible();
  await expect(stats.getByText('1', { exact: true })).toBeVisible();
  await expect(cards.getByRole('article')).toHaveCount(3);
  await expect(cards.getByText(/다른 사용자의/)).toHaveCount(0);
  const publicCard = cards.getByRole('article').filter({ hasText: '별빛 우체국' });
  await expect(publicCard).toContainText('연동됨 · 최근 7일 내 수신');
  await expect(publicCard).toContainText('연동됨 · 최근 수신 미관측');
  await expect(publicCard).toContainText('만료됨');
  await expect(publicCard).toContainText('개발 일지 8개');
  await expect(publicCard).toContainText('팔로워 24명');
  await expect(publicCard.locator('time')).toHaveAttribute('datetime', '2026-12-08T04:00:00Z');
  await expect(publicCard.locator('[data-cover]')).toHaveAttribute('data-cover', 'default');
  expect(await cards.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(info.project.name === 'mobile' ? 1 : 2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: info.outputPath('cards.png'), fullPage: true });

  const main = page.getByRole('main');
  await main.getByRole('link', { name: '공개', exact: true }).click();
  await expect(cards.getByRole('article')).toHaveCount(2);
  await main.getByRole('link', { name: '목록형', exact: true }).click();
  await expect(page).toHaveURL(/filter=public.*view=list/);
  expect(await publicCard.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(info.project.name === 'mobile' ? 1 : 2);
  await page.screenshot({ path: info.outputPath('list.png'), fullPage: true });
  await publicCard.getByRole('link', { name: '공개 페이지 보기' }).click();
  await expect(page).toHaveURL(`/projects/${id(101)}?view=public`);
  await expect(page.getByRole('link', { name: '프로젝트 관리' })).toBeVisible();
  await page.goBack();
  await main.getByRole('link', { name: '비공개', exact: true }).click();
  await expect(cards.getByRole('article')).toHaveCount(1);
  await expect(cards.getByRole('heading', { name: privateName })).toBeVisible();
  await expect(cards.getByRole('link', { name: '공개 페이지 보기' })).toHaveCount(0);
  await main.getByRole('link', { name: 'DEMO', exact: true }).click();
  await expect(cards.getByRole('article')).toHaveCount(1);
  await expect(cards.getByText('시뮬레이션 모드')).toBeVisible();
  await cards.getByRole('link', { name: '프로젝트 관리' }).click();
  await expect(page).toHaveURL(`/projects/${id(99)}`);
  await expect(page.getByRole('tab', { name: '개요' })).toBeVisible();
});

test('server filters before the cursor and layout switching preserves the next page', async ({ page, request }) => {
  const rows = Array.from({ length: 51 }, (_, n) => ({
    id: id(n), owner_id: owner, name: `공개 테스트 ${n}`, visibility: 'public',
  }));
  await request.post(`${backend}/__test/my-projects`, { data: { projects: [...rows, projects[1]] } });
  await page.goto('/projects?filter=public');
  const cards = page.getByRole('list', { name: '프로젝트 목록' });
  await expect(cards.getByRole('article')).toHaveCount(50);
  await expect(page.getByRole('region', { name: '프로젝트 현황' }).getByText('52', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: '다음 페이지' }).click();
  await expect(cards.getByRole('article')).toHaveCount(1);
  await page.getByRole('link', { name: '목록형' }).click();
  await expect(page).toHaveURL(/filter=public.*view=list.*cursor=/);
  await expect(cards.getByRole('heading', { name: '공개 테스트 0' })).toBeVisible();
});

test('owner list distinguishes loading, request failure, empty account and empty filter', async ({ page, request }, info) => {
  await request.post(`${backend}/__test/my-projects`, { data: { delay: 1500, fail: true } });
  await page.goto('/projects', { waitUntil: 'commit' });
  const main = page.getByRole('main');
  await expect(main.getByRole('status')).toHaveText('프로젝트를 불러오는 중…');
  await expect(main.getByRole('alert')).toContainText('프로젝트를 불러오지 못했습니다.');
  await request.post(`${backend}/__test/my-projects`, { data: {} });
  await main.getByRole('button', { name: '다시 시도' }).click();
  await expect(main.getByText('등록한 프로젝트가 없습니다.')).toBeVisible();
  await page.screenshot({ path: info.outputPath('empty.png'), fullPage: true });
  await main.getByRole('link', { name: '프로젝트 등록', exact: true }).click();
  await expect(page).toHaveURL('/projects/new');
  await request.post(`${backend}/__test/my-projects`, { data: { projects: [projects[1]] } });
  await page.goto('/projects?filter=public');
  await expect(main.getByText('조건에 해당하는 프로젝트가 없습니다.')).toBeVisible();
  await main.getByRole('link', { name: '필터 초기화' }).click();
  await expect(main.getByRole('heading', { name: privateName })).toBeVisible();
});
