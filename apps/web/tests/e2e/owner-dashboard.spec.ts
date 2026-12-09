import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('owner dashboard navigation keeps the draft and fits the viewport', async ({ page, context, request }, testInfo) => {
  const headers = { Origin: 'http://127.0.0.1:3100' };
  await request.post('http://127.0.0.1:54329/__test/reset');
  expect((await context.request.post('/api/auth/login', { headers, data: {
    email: 'a@example.test', password: 'simulation-password',
  } })).ok()).toBeTruthy();
  const created = await context.request.post('/api/v1/projects', { headers, data: {
    request_id: randomUUID(), name: '별빛 우체국', description: '작은 별에 편지를 배달하는 게임',
    genre: '어드벤처', status: 'developing', visibility: 'public', overview_consent_version: 'development-overview-v1',
  } });
  expect(created.status()).toBe(201);
  const { project: { id } } = await created.json();
  expect((await request.post('http://127.0.0.1:54329/__test/dashboard', { data: { id } })).ok()).toBeTruthy();
  await page.routeWebSocket('**/realtime/v1/websocket*', socket => socket.onMessage(raw => {
    const [joinRef, ref, topic, event, payload] = JSON.parse(String(raw));
    const response = event === 'phx_join' ? { postgres_changes: [{ ...payload.config.postgres_changes[0], id: 1 }] } : {};
    socket.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));
    if (event === 'phx_join') socket.send(JSON.stringify([joinRef, null, topic, 'system', { status: 'ok', extension: 'postgres_changes' }]));
  }));
  await page.goto(`/projects/${id}`);

  const tabs = page.getByRole('tablist', { name: '프로젝트 관리' });
  const names = ['개요', '개발 일지', '커뮤니티', '도구 연동', '프로젝트 설정'];
  await expect(tabs.getByRole('tab')).toHaveText(names);
  await expect(tabs.getByRole('tab', { name: '개요' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('list', { name: '최근 30일 개발 활동' }).getByRole('listitem')).toHaveCount(30);
  await expect(page.getByRole('definition').filter({ hasText: /^15일$/ })).toBeVisible();
  if (testInfo.project.name === 'mobile') {
    await expect(tabs).toHaveAttribute('aria-orientation', 'horizontal');
    expect(await tabs.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
  }
  await tabs.getByRole('tab', { name: '개요' }).focus();
  await page.keyboard.press(page.viewportSize()!.width <= 620 ? 'ArrowRight' : 'ArrowDown');
  await expect(tabs.getByRole('tab', { name: '개발 일지' })).toBeFocused();
  await tabs.getByRole('tab', { name: '개요' }).click();
  await page.getByRole('button', { name: '개발 일지 작성' }).click();
  await expect(page.getByRole('heading', { name: '보호된 비공개 초안' })).toBeVisible();
  await page.getByLabel('일지 제목').fill('작성 중인 제목');
  await page.getByLabel('일지 내용').fill('작성 중인 본문');

  for (const [index, name] of names.entries()) {
    await tabs.getByRole('tab', { name, exact: true }).click();
    const panel = page.getByRole('tabpanel', { name, exact: true });
    await expect(panel).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    const screenshot = testInfo.outputPath(`owner-${index + 1}.png`);
    await page.screenshot({ path: screenshot, fullPage: true, animations: 'disabled' });
    await testInfo.attach(name, { path: screenshot, contentType: 'image/png' });
  }
  await page.getByLabel('외부 게임 플레이 링크').fill('https://example.com/game');
  await page.getByRole('button', { name: '게임 링크 저장' }).click();
  await expect(page.getByRole('link', { name: '외부에서 게임 플레이' })).toHaveAttribute('href', 'https://example.com/game');
  await tabs.getByRole('tab', { name: '개발 일지' }).click();
  await page.goBack();
  await expect(tabs.getByRole('tab', { name: '프로젝트 설정' })).toHaveAttribute('aria-selected', 'true');
  await page.goForward();
  await expect(page.getByLabel('일지 제목')).toHaveValue('작성 중인 제목');
  await expect(page.getByLabel('일지 내용')).toHaveValue('작성 중인 본문');
  await page.getByRole('link', { name: '공개 페이지 보기' }).click();
  await expect(page.getByRole('heading', { name: '별빛 우체국' })).toBeVisible();
  await expect(page.getByRole('tablist', { name: '프로젝트 관리' })).toHaveCount(0);
  await expect(page.getByLabel('일지 제목')).toHaveCount(0);
  await expect(page.getByText('보호된 비공개 초안')).toHaveCount(0);
  await expect(page.getByText('비공개 피드백 예시')).toHaveCount(0);
  await page.getByText('댓글 보기', { exact: true }).click();
  await expect(page.getByText('별빛 표식이 길을 찾는 데 도움이 됐어요.')).toBeVisible();
  await expect(page.getByRole('link', { name: '외부에서 게임 플레이' })).toHaveAttribute('href', 'https://example.com/game');
  await expect(page.getByRole('heading', { name: '자동 공개 개발 현황' })).toBeVisible();
  const publicPreview = await context.request.get(`/projects/${id}?view=public`);
  const html = await publicPreview.text();
  expect(html).not.toContain('보호된 비공개 초안');
  expect(html).not.toContain('비공개 피드백 예시');
});
