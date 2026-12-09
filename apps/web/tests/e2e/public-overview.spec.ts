import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('public overview requires consent and disappears when unpublished', async ({ page, context, request }) => {
  const headers = { Origin: 'http://127.0.0.1:3100' };
  await request.post('http://127.0.0.1:54329/__test/reset');
  expect((await context.request.post('/api/auth/login', { headers, data: {
    email: 'a@example.test', password: 'simulation-password',
  } })).status()).toBe(200);

  expect((await context.request.post('/api/v1/projects', { headers, data: {
    request_id: randomUUID(), name: 'No consent', description: '', genre: '', status: 'planning', visibility: 'public',
  } })).status()).toBe(422);

  await page.goto('/projects/new');
  await page.getByLabel('프로젝트 이름').fill('Consent project');
  await page.getByRole('radio', { name: /^공개 프로젝트/ }).check();
  const consent = page.getByRole('checkbox', { name: '기본 개발 현황 자동 공개에 동의합니다.' });
  await expect(consent).toBeVisible();
  await consent.check();
  await page.getByRole('button', { name: '프로젝트 등록', exact: true }).click();
  await page.getByText('자동 공개 개발 현황 자세히 보기', { exact: true }).click();
  await expect(page.getByRole('heading', { name: '자동 공개 개발 현황' })).toBeVisible();
  await expect(page.getByText('AI 활용 관측 데이터가 없습니다.', { exact: false })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: '동일 스크립트 단시간 반복 수정 관측됨' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: '단시간 Play Mode 반복 진입 분석 불충분' })).toBeVisible();
  await expect(page.getByText('식별 가능 변경 20/25건', { exact: false })).toBeVisible();
  const project = new URL(page.url()).pathname;
  const overview = `/api/v1${project}/development-overview`;
  const publicResponse = await request.get(overview);
  expect(publicResponse.status()).toBe(200);
  const { overview: payload } = await publicResponse.json();
  expect(Object.keys(payload.patterns).sort()).toEqual([
    'clock_excluded_events', 'delayed_events', 'ends_at', 'identifiable_changes',
    'identifiable_percent', 'rules', 'starts_at', 'total_changes', 'version',
  ]);

  await page.getByRole('tab', { name: '프로젝트 설정' }).click();
  await page.getByRole('button', { name: '프로젝트 비공개로 전환' }).click();
  await expect(page.getByRole('button', { name: '프로젝트 공개', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: '개요' }).click();
  await expect(page.getByText('자동 공개 개발 현황 자세히 보기', { exact: true })).toHaveCount(0);
  expect((await request.get(overview)).status()).toBe(404);
});
