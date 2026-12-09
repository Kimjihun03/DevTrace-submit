import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('public detail links existing activity, project actions, and community tabs', async ({ page, context, request, browser }, testInfo) => {
  const baseURL = 'http://127.0.0.1:3100';
  const backend = 'http://127.0.0.1:54329';
  const headers = { Origin: baseURL };
  await request.post(`${backend}/__test/reset`);
  expect((await request.post('/api/auth/login', { headers, data: { email: 'a@example.test', password: 'simulation-password' } })).ok()).toBeTruthy();
  const created = await request.post('/api/v1/projects', { headers, data: {
    request_id: randomUUID(), name: '별빛 우체국', description: '작은 우주선을 타고 별 사이를 여행하며 잃어버린 편지를 배달하는 탐험 게임입니다.', genre: '어드벤처',
    status: 'developing', visibility: 'public', overview_consent_version: 'development-overview-v1',
  } });
  expect(created.status()).toBe(201);
  const { project: { id } } = await created.json();
  const path = `/projects/${id}`;
  expect((await request.post(`${backend}/__test/dashboard`, { data: { id } })).ok()).toBeTruthy();
  expect((await request.patch(`/api/v1${path}/play-link`, { headers, data: { url: 'https://example.com/game' } })).ok()).toBeTruthy();
  const posts = [['technical', '카메라 회전 문제'], ['ideas', '새 배달 경로 아이디어'], ['feedback', '초반 난이도에 대한 의견'], ['announcement', '첫 번째 프로토타입 안내']];
  for (const [kind, title] of posts) {
    expect((await request.post(`/api/v1${path}/board`, { headers, data: { action: 'create_post', kind, title, body: '개발 중인 게임에 대한 게시글입니다.' } })).status()).toBe(201);
  }

  await page.goto(path);
  await expect(page.getByText('기본 커버', { exact: true })).toBeVisible();
  expect((await page.request.get('/default-project-cover.svg')).ok()).toBeTruthy();
  await expect(page.getByRole('link', { name: '로그인하여 팔로우' })).toHaveAttribute('href', `/auth/login?${new URLSearchParams({ returnTo: new URL(page.url()).pathname })}`);
  expect((await context.request.post('/api/auth/login', { headers, data: { email: 'b@example.test', password: 'simulation-password' } })).ok()).toBeTruthy();
  await page.reload();
  await expect(page.getByRole('heading', { name: '별빛 우체국' })).toBeVisible();
  await expect(page.getByRole('link', { name: '외부에서 게임 플레이' })).toHaveAttribute('href', 'https://example.com/game');
  await expect(page.getByRole('list', { name: '최근 30일 개발 활동 달력, 한국 시간' }).getByRole('listitem')).toHaveCount(30);
  await page.getByRole('button', { name: '프로젝트 팔로우' }).click();
  await expect(page.getByRole('button', { name: '팔로우 취소' })).toHaveAttribute('aria-pressed', 'true');
  const tabs = page.getByRole('tablist', { name: '프로젝트 콘텐츠' });
  await page.getByText('댓글 보기', { exact: true }).click();
  await page.getByLabel('댓글 작성').fill('공개 일지 댓글');
  await page.getByRole('button', { name: '댓글 등록' }).click();
  await expect(page.getByText('공개 일지 댓글', { exact: true })).toBeVisible();
  const comment = page.getByRole('article').filter({ has: page.getByText('공개 일지 댓글', { exact: true }) }).last();
  await comment.getByRole('button', { name: '수정' }).click();
  await comment.getByLabel('댓글 수정').fill('수정한 일지 댓글');
  await comment.getByRole('button', { name: '수정 저장' }).click();
  await expect(page.getByText('수정한 일지 댓글', { exact: true })).toBeVisible();
  await page.locator('.community-message').filter({ hasText: '수정한 일지 댓글' }).getByRole('button', { name: '삭제' }).click();
  await expect(page.getByText('수정한 일지 댓글', { exact: true })).toHaveCount(0);
  await page.getByText('댓글 보기', { exact: true }).click();

  for (const [index, label] of ['개발 일지', '개발 현황', '커뮤니티'].entries()) {
    if (index === 1) {
      await page.getByRole('button', { name: '자세히 보기' }).click();
      await expect(tabs.getByRole('tab', { name: label })).toBeFocused();
      await expect(page.getByRole('heading', { name: '반복 활동 패턴 분석' })).toBeVisible();
    } else if (index === 2) {
      await page.keyboard.press('ArrowRight');
      await expect(tabs.getByRole('tab', { name: label })).toBeFocused();
    }
    await expect(page.getByRole('tabpanel', { name: label })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    const screenshot = testInfo.outputPath(`public-${index + 1}.png`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: screenshot, fullPage: true, animations: 'disabled' });
  }

  const board = page.getByRole('region', { name: '개발자 게시글' });
  const filters = board.getByRole('navigation', { name: '게시글 유형' });
  for (const [index, label] of ['기술 질문', '아이디어 모집', '의견 요청', '공지사항'].entries()) {
    await filters.getByRole('link', { name: label }).click();
    await expect(filters.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page');
    await expect(board.getByRole('listitem')).toHaveCount(1);
    await expect(board.getByRole('link', { name: posts[index][1] })).toBeVisible();
  }
  await filters.getByRole('link', { name: '기술 질문' }).click();
  await board.getByRole('link', { name: '카메라 회전 문제' }).click();
  await page.getByLabel('답변 작성').fill('카메라 설정을 확인해 보세요.');
  await page.getByRole('button', { name: '답변 등록' }).click();
  await expect(board.getByText('카메라 설정을 확인해 보세요.')).toBeVisible();

  const feedback = page.getByRole('textbox', { name: '비공개 피드백', exact: true });
  await feedback.fill('작성자와 소유자만 볼 메시지');
  await tabs.getByRole('tab', { name: '개발 일지' }).click();
  await page.goBack();
  await expect(feedback).toHaveValue('작성자와 소유자만 볼 메시지');
  await page.getByRole('button', { name: '피드백 보내기' }).click();
  await expect(page.getByText('작성자와 소유자만 볼 메시지', { exact: true })).toBeVisible();
  const guest = await browser.newContext({ baseURL, viewport: page.viewportSize()! });
  try {
    const guestPage = await guest.newPage();
    await guestPage.goto(`${path}?tab=community`);
    await expect(guestPage.getByText('작성자와 소유자만 볼 메시지', { exact: true })).toHaveCount(0);
    await expect(guestPage.getByRole('textbox', { name: '비공개 피드백', exact: true })).toHaveCount(0);
  } finally { await guest.close(); }
});
