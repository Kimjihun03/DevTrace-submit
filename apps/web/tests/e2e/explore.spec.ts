import { expect, test } from '@playwright/test';
import { randomUUID as fixtureId } from 'node:crypto';

test('a lost gallery cursor offers a filtered return for all three sorts', async ({ page, request }) => {
  const fixture = 'http://127.0.0.1:54329/__test';
  for (const sort of ['activity', 'new', 'name']) {
    for (const remove of [false, true]) {
      await request.post(`${fixture}/reset`);
      const projects = Array.from({ length: 26 }, (_, index) => ({
        id: fixtureId(), name: `Cursor ${String(index).padStart(2, '0')}`, visibility: 'public', genre: 'Puzzle',
        is_demo: index === 25, created_at: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
      }));
      await request.post(`${fixture}/gallery`, { data: { projects } });
      await page.goto(`/explore?q=Cursor&genre=Puzzle&mode=all&sort=${sort}`);
      const next = page.getByRole('link', { name: '다음 프로젝트' });
      const id = new URL((await next.getAttribute('href'))!, page.url()).searchParams.get('cursor');
      await request.post(`${fixture}/gallery-remove`, { data: { id, remove } });
      await next.click();
      await expect(page.getByText('프로젝트 목록이 변경되었습니다.')).toBeVisible();
      await expect(page.getByRole('list', { name: '프로젝트 목록' })).toHaveCount(0);
      const first = page.getByRole('link', { name: '첫 페이지' });
      await expect(first).toHaveAttribute('href', new RegExp(`q=Cursor.*genre=Puzzle.*mode=all.*sort=${sort}`));
      await first.click();
      await expect(page.getByRole('list', { name: '프로젝트 목록' }).getByRole('listitem')).toHaveCount(24);
    }
  }
});

const backend = 'http://127.0.0.1:54329';
const names = ['별빛 우체국', '심연의 생존자', '작은 정원', '네온 러너', '잊혀진 왕국', 'DevTrace 데모'];
const genres = ['어드벤처', '로그라이크', '시뮬레이션', '액션', 'RPG', '액션'];
const summaries = [
  '별과 별 사이를 여행하며 잃어버린 편지를 배달하는 감성 탐험 게임',
  '몰려오는 적을 상대하며 심연의 비밀을 파헤치는 액션 로그라이크',
  '새싹을 키우고 동물 친구를 만나는 나만의 정원 꾸미기',
  '사이버펑크 도시의 옥상을 질주하는 플랫폼 액션',
  '잊혀진 왕국의 지도를 펼치고 떠나는 모험',
  '개발 기록과 커뮤니티 기능을 체험하는 시뮬레이션 프로젝트',
];
const recent = '2026-12-08';
const projects = Array.from({ length: 28 }, (_, index) => ({
  id: `e8190000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  name: index === 27 ? '비공개 프로젝트' : names[index] ?? `테스트 프로젝트 ${index}`,
  developer_name: index === 26 ? 'Only On Page Two' : ['Studio Orbit', 'Abyss Studio', 'Green Room', 'Neon Works', 'Moonlight', 'DevTrace'][index] ?? '검색 검증',
  visibility: index === 27 ? 'private' : 'public',
  is_demo: index === 5,
  genre: genres[index] ?? '퍼즐',
  description: summaries[index] ?? '긴 프로젝트 소개 '.repeat(30),
  followers: [24, 38, 16, 31, 20][index] ?? 0,
  status: ['developing', 'testing', 'released', 'developing', 'planning'][index] ?? 'developing',
  last_activity_date: index === 0 ? recent : index < 6 ? '2026-12-07' : null,
  created_at: index === 1 ? '2026-12-08T00:00:00Z' : `2026-11-${String(28 - index).padStart(2, '0')}T00:00:00Z`,
}));

test.beforeEach(async ({ request }) => {
  await request.post(`${backend}/__test/reset`);
});

test('gallery applies filters and sorts across all pages and keeps the responsive card layout', async ({ page, request }, info) => {
  await request.post(`${backend}/__test/gallery`, { data: { projects } });
  await page.goto('/explore');
  const gallery = page.getByRole('list', { name: '프로젝트 목록' });
  const rows = gallery.getByRole('listitem');
  const search = page.getByRole('searchbox', { name: '프로젝트 검색' });
  await expect(rows).toHaveCount(24);
  await expect(page.getByRole('status')).toHaveText('프로젝트 27개');
  await expect(rows.first()).toContainText('별빛 우체국');
  await expect(rows.first()).toContainText('Studio Orbit');
  await expect(rows.first()).toContainText('팔로워 24명');
  await expect(rows.first().locator('time')).toHaveAttribute('datetime', recent);
  await expect(gallery.getByText('DEMO', { exact: true })).toHaveCount(1);
  await expect(gallery.getByText('비공개 프로젝트')).toHaveCount(0);
  await expect(rows.first().locator('[data-cover]')).toHaveAttribute('data-cover', 'default');
  const columns = { desktop: 3, tablet: 2, mobile: 1 }[info.project.name];
  expect(await gallery.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(columns);
  expect(await rows.first().locator('[data-cover]').evaluate(node => node.clientWidth / node.clientHeight)).toBeCloseTo(16 / 9, 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  if (info.project.name === 'mobile') {
    expect(await page.getByRole('group', { name: '장르 필터' }).evaluate(node => node.scrollWidth > node.clientWidth)).toBeTruthy();
  }
  await page.screenshot({ path: info.outputPath('gallery.png') });
  await page.getByRole('link', { name: '다음 프로젝트' }).click();
  await expect(page).toHaveURL(/cursor=/);
  await expect(rows).toHaveCount(3);
  await expect(page.getByRole('status')).toHaveText('프로젝트 27개');
  await expect(rows.last()).toContainText('Only On Page Two');
  await page.getByRole('link', { name: '첫 페이지' }).click();
  await expect(rows).toHaveCount(24);
  await search.fill('Only On Page Two');
  await search.press('Enter');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('테스트 프로젝트 26');
  await page.getByRole('link', { name: '초기화', exact: true }).click();
  await page.getByRole('button', { name: '액션', exact: true }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole('checkbox', { name: '데모 포함' }).uncheck();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('네온 러너');
  await page.screenshot({ path: info.outputPath('filtered.png'), fullPage: true });
  await page.getByRole('link', { name: '초기화', exact: true }).click();
  await expect(rows).toHaveCount(24);
  const sort = page.getByRole('combobox', { name: '정렬', exact: true });
  await sort.selectOption('new');
  await expect(rows.first()).toContainText('심연의 생존자');
  await sort.selectOption('name');
  await expect(rows.first()).toContainText('DevTrace 데모');
  await search.fill('비공개 프로젝트');
  await search.press('Enter');
  await expect(page.getByRole('status')).toHaveText('프로젝트 0개');
  await expect(page.getByText('검색 결과가 없습니다.')).toBeVisible();
  await page.screenshot({ path: info.outputPath('empty.png'), fullPage: true });
  await page.getByRole('link', { name: '필터 초기화' }).click();
  await gallery.getByRole('link', { name: '별빛 우체국', exact: true }).click();
  await expect(page).toHaveURL(`/projects/${projects[0].id}`);
  await expect(page.getByRole('heading', { name: '별빛 우체국', exact: true })).toBeVisible();
});

test('gallery streams a loading state then distinguishes errors from empty results and can retry', async ({ page, request }, info) => {
  await request.post(`${backend}/__test/gallery`, { data: { delay: 1500, fail: true } });
  await page.goto('/explore', { waitUntil: 'commit' });
  await expect(page.locator('[data-loading="cards"]')).toBeVisible();
  await expect(page.getByRole('searchbox', { name: '프로젝트 검색' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('skeleton.png'), fullPage: true });
  await expect(page.getByRole('main').getByRole('alert')).toContainText('공개 프로젝트를 불러오지 못했습니다.');
  await expect(page.getByText('검색 결과가 없습니다.')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('error.png'), fullPage: true });
  await request.post(`${backend}/__test/gallery`, { data: {} });
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page.getByText('검색 결과가 없습니다.')).toBeVisible();

  await request.post(`${backend}/__test/gallery`, { data: { delay: 800, projects: [projects[0]] } });
  await page.goto('/explore', { waitUntil: 'commit' });
  const skeleton = page.locator('[data-loading="cards"]');
  await expect(skeleton).toBeVisible();
  const loadingTop = (await skeleton.boundingBox())!.y;
  const cards = page.getByRole('list', { name: '프로젝트 목록' });
  await expect(cards).toBeVisible();
  expect(Math.abs((await cards.boundingBox())!.y - loadingTop)).toBeLessThanOrEqual(4);
});
