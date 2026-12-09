import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const backend = 'http://127.0.0.1:54329';
const origin = 'http://127.0.0.1:3100';
const credentials = { email: 'a@example.test', password: 'simulation-password' };
const headers = { Origin: origin };

async function signIn(page: Page) {
  expect((await page.request.post('/api/auth/login', { headers, data: credentials })).ok()).toBe(true);
}

async function project(page: Page, visibility = 'public') {
  const response = await page.request.post('/api/v1/projects', { headers, data: {
    request_id: randomUUID(), name: 'DevTrace 상태 검증 프로젝트', genre: '어드벤처', description: '검증용 공개 프로젝트',
    status: 'developing', visibility, ...(visibility === 'public' ? { overview_consent_version: 'development-overview-v1' } : {}),
  } });
  expect(response.status()).toBe(201);
  return (await response.json()).project.id as string;
}

async function snapshot(page: Page, info: TestInfo, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true, animations: 'disabled',
    style: '.skip-link:not(:focus) { visibility: hidden; }' });
}

test.beforeEach(async ({ request }) => {
  await request.post(`${backend}/__test/reset`);
});

test('guest and owner states retain page controls, accessible actions and approved layouts', async ({ page, browser }, info) => {
  const context = await browser.newContext({ viewport: page.viewportSize()!, isMobile: info.project.name === 'mobile',
    hasTouch: info.project.name === 'mobile', reducedMotion: 'reduce' });
  try {
    const guest = await context.newPage();
    const errors: string[] = [];
    for (const target of [guest, page]) {
      target.on('pageerror', error => errors.push(error.message));
      target.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.routeWebSocket('**/realtime/v1/websocket*', () => {});
    await guest.goto(origin);
    await snapshot(guest, info, 'home');
    await guest.goto(`${origin}/explore?q=존재하지않는게임`);
    await expect(guest.getByRole('searchbox')).toHaveValue('존재하지않는게임');
    await expect(guest.getByText('검색 결과가 없습니다.')).toBeVisible();
    await snapshot(guest, info, 'explore-empty');
    const reset = guest.getByRole('link', { name: '필터 초기화' });
    await reset.focus();
    await expect(reset).toHaveCSS('outline-style', 'solid');
    await reset.press('Enter');
    await expect(guest.getByRole('searchbox')).toHaveValue('');
    await guest.goto(`${origin}/auth/login`);
    await snapshot(guest, info, 'login');
    await guest.goto(`${origin}/auth/signup`);
    await snapshot(guest, info, 'signup');
    await signIn(page);
    await page.goto('/projects');
    await expect(page.getByText('등록한 프로젝트가 없습니다.')).toBeVisible();
    await snapshot(page, info, 'projects-empty');
    await page.goto('/projects/new');
    await snapshot(page, info, 'registration');
    const id = await project(page);
    const path = `/projects/${id}`;
    await guest.goto(origin + path);
    await expect(guest.getByText('아직 공개된 개발 일지가 없습니다.')).toBeVisible();
    await expect(guest.getByText('최근 30일간 관측된 개발 활동이 없습니다.')).toBeVisible();
    await snapshot(guest, info, 'public-logs');
    await guest.getByRole('tab', { name: '커뮤니티' }).click();
    await expect(guest.getByText('아직 공개된 게시글이 없습니다.')).toBeVisible();
    const board = guest.getByRole('region', { name: '개발자 게시글' });
    await board.getByRole('link', { name: '기술 질문' }).click();
    await expect(board.getByText('선택한 유형의 게시글이 없습니다.')).toBeVisible();
    await board.getByRole('link', { name: '필터 초기화' }).click();
    await expect(board.getByText('아직 공개된 게시글이 없습니다.')).toBeVisible();
    await expect(guest.getByRole('region', { name: '비공개 피드백' }).getByRole('link',{name:'로그인'})).toBeVisible();
    await snapshot(guest, info, 'public-community');
    await page.goto(path);
    await expect(page.getByRole('button', { name: '도구 연동 확인' })).toBeVisible();
    await snapshot(page, info, 'owner-overview');
    await page.getByRole('tab', { name: '개발 일지' }).click();
    await expect(page.getByText('아직 작성한 개발 일지가 없습니다.')).toBeVisible();
    await page.getByText('새 개발 일지 작성', { exact:true }).click();
    await page.getByLabel('일지 제목').fill('작성 중인 검증 일지');
    await snapshot(page, info, 'owner-draft');
    await page.getByRole('tab', { name:'커뮤니티' }).click();
    await expect(page.getByText('아직 등록한 게시글이 없습니다.')).toBeVisible();
    await expect(page.getByRole('button', { name: '새 게시글 작성' })).toBeVisible();
    await snapshot(page, info, 'owner-board');
    await page.goto(`${path}?view=public&tab=community`);
    await expect(page.getByText('아직 공개된 게시글이 없습니다.')).toBeVisible();
    await expect(page.getByRole('link', { name: /로그인/ })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('public answer login returns to the same post and filters external destinations', async ({ page, browser }) => {
  await signIn(page);
  const id = await project(page);
  const result = await page.request.post(`/api/v1/projects/${id}/board`, { headers, data: {
    action: 'create_post', kind: 'technical', title: '상태 검증 질문', body: '답변을 남겨 주세요.',
  } });
  expect(result.status()).toBe(201);
  const item = (await result.json()).id;
  const guest = await browser.newPage({ viewport: page.viewportSize()! });
  try {
    await guest.goto(`${origin}/projects/${id}?tab=community&post=${item}`);
    await guest.getByRole('region', { name: '개발자 게시글' }).getByRole('link', { name: '로그인', exact: true }).click();
    await expect(guest).toHaveURL(/\/auth\/login\?returnTo=/);
    const target = new URL(guest.url()).searchParams.get('returnTo');
    expect(target).toBe(`/projects/${id}?tab=community&post=${item}#project-board`);
    await guest.getByLabel('이메일', { exact: true }).fill('b@example.test');
    await guest.getByLabel('비밀번호', { exact: true }).fill(credentials.password);
    await guest.getByRole('button', { name: '로그인', exact: true }).click();
    await expect(guest).toHaveURL(origin + target);
    await expect(guest.getByLabel('답변 작성')).toBeVisible();
    for (const invalid of ['//external.example/', '/\\external.example', '/%2f%2fexternal.example', '/api/auth/login']) {
      await guest.goto(`${origin}/auth/login?returnTo=${encodeURIComponent(invalid)}`);
      await expect(guest).toHaveURL(`${origin}/projects`);
    }
  } finally { await guest.close(); }
});

test('confirmed session expiry preserves unsaved logs and board posts in the current tab', async ({ page, request }, info) => {
  await signIn(page);
  const id = await project(page, 'private');
  await page.routeWebSocket('**/realtime/v1/websocket*', () => {});
  await page.goto(`/projects/${id}?section=devlogs`);
  await page.getByText('새 개발 일지 작성', { exact: true }).click();
  await page.getByLabel('일지 제목').fill('로그인이 만료되기 전에 작성한 제목');
  await page.getByLabel('일지 내용').fill('저장 전 내용');
  await request.post(`${backend}/__test/revoke`);
  await page.getByRole('button', { name: '비공개 초안 저장' }).click();
  await expect(page.getByText('로그인 세션이 만료되었습니다.')).toBeVisible();
  const reauth = page.getByRole('link', { name: '새 탭에서 로그인' });
  await expect(reauth).toHaveAttribute('target', '_blank');
  expect(new URL(await reauth.getAttribute('href') ?? '', origin).searchParams.get('returnTo')).toBe(`/projects/${id}?section=devlogs#owner-draft`);
  await expect(page.getByLabel('일지 제목')).toHaveValue('로그인이 만료되기 전에 작성한 제목');
  await expect(page.getByLabel('일지 내용')).toHaveValue('저장 전 내용');
  await snapshot(page, info, 'expired-draft');

  await signIn(page);
  await page.goto(`/projects/${id}?section=community`);
  await page.getByRole('button', { name: '새 게시글 작성' }).click();
  await page.getByLabel('게시글 제목').fill('저장 전 게시글');
  await page.getByLabel('게시글 내용').fill('게시글 본문 유지 검증');
  await page.getByRole('button', { name: '미리보기' }).click();
  await request.post(`${backend}/__test/revoke`);
  await page.getByRole('button', { name: '게시글 저장' }).click();
  await expect(page.getByText('로그인 세션이 만료되었습니다.')).toBeVisible();
  await page.getByRole('button', { name: '작성으로 돌아가기' }).click();
  await expect(page.getByLabel('게시글 제목')).toHaveValue('저장 전 게시글');
  await expect(page.getByLabel('게시글 내용')).toHaveValue('게시글 본문 유지 검증');
});
