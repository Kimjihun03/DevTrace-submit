import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('draft record picker filters without losing selections or moving the list on live inserts', async ({ page, context, request }, testInfo) => {
  const headers = { Origin: 'http://127.0.0.1:3100' };
  const backend = 'http://127.0.0.1:54329';
  await request.post(`${backend}/__test/reset`);
  expect((await context.request.post('/api/auth/login', { headers, data: {
    email: 'a@example.test', password: 'simulation-password',
  } })).ok()).toBeTruthy();
  const created = await context.request.post('/api/v1/projects', { headers, data: {
    request_id: randomUUID(), name: '별빛 우체국', description: '필터 검증', genre: '퍼즐',
    status: 'developing', visibility: 'public', overview_consent_version: 'development-overview-v1',
  } });
  expect(created.status()).toBe(201);
  const { project: { id } } = await created.json();
  expect((await request.post(`${backend}/__test/dashboard`, { data: { id } })).ok()).toBeTruthy();
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  const date = Date.parse('2026-12-07T12:00:00Z');
  const rows = Array.from({ length: 56 }, (_, index) => ({
    id: randomUUID(), kind: index % 2 ? 'play.entered' : 'script.changed', source: 'system_auto',
    occurred_at: new Date(date - index * 60000).toISOString(), received_at: new Date(date - index * 60000).toISOString(),
  }));
  const queries: URLSearchParams[] = [];
  await page.route('**/rest/v1/development_events?*', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const params = new URL(route.request().url()).searchParams;
    queries.push(params);
    const cursor = /received_at\.lt\.([^,]+)/.exec(params.get('or') ?? '')?.[1];
    const matches = rows.filter(row => (!params.has('kind') || params.get('kind') === `eq.${row.kind}`)
      && (!cursor || row.received_at < cursor) && params.getAll('occurred_at').every(filter => {
        const boundary = Date.parse(filter.slice(filter.indexOf('.') + 1));
        return filter.startsWith('gte.') ? Date.parse(row.occurred_at) >= boundary : Date.parse(row.occurred_at) < boundary;
      }));
    return route.fulfill({ json: matches.slice(0, Number(params.get('limit'))), headers: cors });
  });
  let insert: (row: typeof rows[number]) => void;
  await page.routeWebSocket('**/realtime/v1/websocket*', socket => socket.onMessage(raw => {
    const [joinRef, ref, topic, event, payload] = JSON.parse(String(raw));
    const response = event === 'phx_join' ? { postgres_changes: [{ ...payload.config.postgres_changes[0], id: 1 }] } : {};
    socket.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));
    if (event === 'phx_join') {
      socket.send(JSON.stringify([joinRef, null, topic, 'system', { status: 'ok', extension: 'postgres_changes' }]));
      insert = row => socket.send(JSON.stringify([joinRef, null, topic, 'postgres_changes', {
        ids: [1], data: { type: 'INSERT', schema: 'public', table: 'development_events', columns: [], record: row },
      }]));
    }
  }));
  await page.goto(`/projects/${id}?section=records`);
  await expect(page.getByRole('tab', { name: '개요', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: '개발 기록', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: '개발 타임라인' })).toBeVisible();
  await expect(page.getByRole('group', { name: '개발 기록 필터' })).toHaveCount(0);
  await page.getByRole('tab', { name: '개발 일지' }).click();
  await page.getByText('새 개발 일지 작성', { exact: true }).click();
  const timeline = page.getByRole('group', { name: '일지에 포함할 개발 기록' });
  const list = timeline.getByRole('region', { name: '개발 기록 목록' });
  const filter = timeline.getByRole('group', { name: '개발 기록 필터' });
  await expect(list.getByRole('listitem')).toHaveCount(50);
  await expect(timeline.getByText('실시간 연결됨')).toBeVisible();
  const selectedId = rows[0].id;
  await list.getByRole('checkbox').first().check();
  await page.getByLabel('일지 제목').fill('검토할 기록');
  await page.getByLabel('일지 내용').fill('금일 개발 기록');
  const filterTop = (await filter.boundingBox())!.y;
  await list.evaluate(element => { element.scrollTop = 380; });
  await expect.poll(() => list.evaluate(element => element.scrollTop)).toBe(380);
  expect((await filter.boundingBox())!.y).toBe(filterTop);
  const live = { ...rows[0], id: randomUUID(), received_at: new Date(date + 1000).toISOString() };
  rows.unshift(live);
  insert!(live);
  insert!(live);
  const notice = timeline.getByRole('button', { name: '새 기록 1건 보기' });
  await expect(notice).toBeVisible();
  await expect(list.getByRole('listitem')).toHaveCount(50);
  expect(await list.evaluate(element => element.scrollTop)).toBe(380);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(await list.locator('li label').first().evaluate(label => getComputedStyle(label).display)).toBe('grid');
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.scrollTo(0, 0);
  });
  const screenshot = testInfo.outputPath('draft-records.png');
  await page.screenshot({ path: screenshot, fullPage: true, animations: 'disabled' });
  await testInfo.attach('새 개발 일지 작성 · 기록 선택과 새 기록 안내', { path: screenshot, contentType: 'image/png' });
  await notice.click();
  await expect(list.getByRole('listitem')).toHaveCount(51);
  expect(await list.evaluate(element => element.scrollTop)).toBe(0);
  await list.getByRole('button', { name: '이전 기록 더 보기' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(57);
  expect(queries.at(-1)?.get('or')).toContain('received_at.lt.');

  await filter.getByLabel('도구').selectOption('unity');
  await filter.getByLabel('이벤트 종류').selectOption('play.entered');
  await filter.getByLabel('시작일').fill('2026-12-07');
  await filter.getByLabel('종료일').fill('2026-12-07');
  await filter.getByRole('button', { name: '필터 적용' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(28);
  await expect(timeline.getByText('1개 선택')).toBeVisible();
  await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0);
  expect(queries.at(-1)?.get('source')).toBe('eq.system_auto');
  expect(queries.at(-1)?.get('kind')).toBe('eq.play.entered');
  expect(queries.at(-1)?.getAll('occurred_at')).toEqual(['gte.2026-12-06T15:00:00.000Z', 'lt.2026-12-07T15:00:00.000Z']);
  const outside = { ...live, id: randomUUID(), kind: 'play.entered', occurred_at: '2026-12-07T15:00:00.000Z' };
  const inside = { ...outside, id: randomUUID(), occurred_at: '2026-12-06T15:00:00.000Z' };
  insert!(outside);
  insert!(inside);
  await expect(list.getByRole('listitem')).toHaveCount(29);
  await expect(list.locator('time[datetime="2026-12-06T15:00:00.000Z"]')).toHaveCount(1);
  await expect(list.locator('time[datetime="2026-12-07T15:00:00.000Z"]')).toHaveCount(0);
  await filter.getByLabel('시작일').fill('2026-12-09');
  await filter.getByRole('button', { name: '필터 적용' }).click();
  await expect(timeline.getByRole('alert')).toHaveText('시작일은 종료일보다 늦을 수 없습니다.');
  await filter.getByLabel('종료일').fill('2026-12-09');
  await filter.getByRole('button', { name: '필터 적용' }).click();
  await expect(list.getByText('조건에 맞는 개발 기록이 없습니다.')).toBeVisible();
  await filter.getByLabel('도구').selectOption('codex');
  await filter.getByRole('button', { name: '필터 적용' }).click();
  await expect(timeline.getByText('Codex 개별 기록은 현재 조회할 수 없습니다.')).toBeVisible();
  await expect(timeline.getByText('최근 30일 공개 집계 · 응답 종료 4건')).toBeVisible();
  await filter.getByLabel('도구').selectOption('claude_code');
  await filter.getByRole('button', { name: '필터 적용' }).click();
  await expect(timeline.getByText('Claude Code 개별 기록은 현재 조회할 수 없습니다.')).toBeVisible();
  await expect(timeline.getByText('표시할 최근 30일 공개 집계가 없습니다.')).toBeVisible();
  await filter.getByRole('button', { name: '필터 초기화' }).click();
  await expect(filter.getByLabel('시작일')).toHaveValue('');
  await expect(list.getByRole('listitem')).toHaveCount(50);
  await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(1);
  await page.route(`**/api/v1/projects/${id}/devlogs/ai`, async route => {
    expect(route.request().postDataJSON()).toEqual({ consent: 'gemini-counts-v1', event_ids: [selectedId] });
    await route.fulfill({ status: 502, json: { error: { message: 'AI 초안 요청 예시 오류' } } });
  });
  await page.getByLabel('위 데이터 전송에 동의합니다.').check();
  await page.getByRole('button', { name: 'AI 비공개 초안 만들기' }).click();
  await expect(page.getByRole('tabpanel', { name: '개발 일지' }).getByRole('alert')).toHaveText('AI 초안 요청 예시 오류');
  await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(1);
  await page.route(`**/api/v1/projects/${id}/devlogs`, async route => {
    if (route.request().method() !== 'POST') return route.continue();
    expect(route.request().postDataJSON()).toMatchObject({ title: '검토할 기록', body: '금일 개발 기록', event_ids: [selectedId] });
    await route.fulfill({ status: 201, json: {} });
  });
  await page.getByRole('button', { name: '비공개 초안 저장' }).click();
  await expect(timeline.getByText('0개 선택')).toBeVisible();
});

test('timeline in the overview merges live inserts and batches statistics refreshes', async ({ context, page, request }, testInfo) => {
  const headers = { Origin: 'http://127.0.0.1:3100' };
  await request.post('http://127.0.0.1:54329/__test/reset');
  expect((await context.request.post('/api/auth/login', { headers, data: {
    email: 'a@example.test', password: 'simulation-password',
  } })).status()).toBe(200);
  const created = await context.request.post('/api/v1/projects', { headers, data: {
    request_id: randomUUID(), name: 'Timeline test', description: '', genre: '', status: 'planning', visibility: 'public',
    overview_consent_version: 'development-overview-v1',
  } });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()).project;
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  let statsQueries = 0;
  let joins = 0;
  const first = { id: randomUUID(), kind: 'script.changed', source: 'system_auto', occurred_at: new Date().toISOString(), received_at: new Date().toISOString() };
  const stored = [first];
  let disconnect: () => Promise<void>;
  let insert: (row: typeof first) => void = () => { throw Error('Realtime join missing'); };
  await page.route('**/rest/v1/development_events?*', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    insert(first);
    await route.fulfill({ json: stored, headers: cors });
  });
  await page.route('**/rest/v1/rpc/development_activity', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    statsQueries++;
    await route.fulfill({ json: [{ day: '2026-12-07', total: statsQueries }], headers: cors });
  });
  await page.routeWebSocket('**/realtime/v1/websocket*', socket => {
    disconnect = () => socket.close();
    socket.onMessage(raw => {
      const [joinRef, ref, topic, event, payload] = JSON.parse(String(raw));
      if (event === 'phx_join') {
        joins++;
        const claims = JSON.parse(Buffer.from(payload.access_token?.split('.')[1] ?? '', 'base64url').toString());
        expect(claims.role).toBe('authenticated');
        socket.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', {
          status: 'ok', response: { postgres_changes: [{ ...payload.config.postgres_changes[0], id: 1 }] },
        }]));
        socket.send(JSON.stringify([joinRef, null, topic, 'system', {
          status: 'ok', extension: 'postgres_changes', message: 'Subscribed to PostgreSQL',
        }]));
        insert = row => socket.send(JSON.stringify([joinRef, null, topic, 'postgres_changes', {
          ids: [1], data: { type: 'INSERT', schema: 'public', table: 'development_events', columns: [], record: row },
        }]));
      } else if (event === 'heartbeat') {
        socket.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]));
      }
    });
  });
  await page.goto(`/projects/${id}`);
  const timeline = page.getByRole('region', { name: '개발 타임라인' });
  await expect(timeline).toBeHidden();
  await page.getByText('전체 기록 보기', { exact: true }).click();
  await expect(timeline.getByText('실시간 연결됨')).toBeVisible();
  await expect(timeline.locator('ol li')).toHaveCount(1);
  await expect(timeline.getByText('2026-12-07 · 1건')).toBeVisible();
  await page.getByRole('tab', { name: '프로젝트 설정' }).click();
  for (let index = 0; index < 5; index++) {
    const row = { ...first, id: randomUUID(), kind: 'play.entered' };
    stored.push(row);
    insert(row);
  }
  await page.getByRole('tab', { name: '개요', exact: true }).click();
  await expect(timeline.locator('ol li')).toHaveCount(6);
  await expect(timeline.getByText('2026-12-07 · 2건')).toBeVisible();
  const screenshot = testInfo.outputPath('overview-records.png');
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.scrollTo(0, 0);
  });
  await page.screenshot({ path: screenshot, fullPage: true, animations: 'disabled' });
  await testInfo.attach('개요 · 전체 기록 보기', { path: screenshot, contentType: 'image/png' });
  expect(statsQueries).toBe(2);
  expect(joins).toBe(1);
  await disconnect!();
  stored.push({ ...first, id: randomUUID(), received_at: '2026-12-07T00:00:00.000Z' });
  await expect(timeline.locator('ol li')).toHaveCount(7, { timeout: 10000 });
  expect((await request.post('/api/auth/login', { headers, data: {
    email: 'b@example.test', password: 'simulation-password',
  } })).status()).toBe(200);
  const other = await page.context().browser()!.newContext({ storageState: await request.storageState() });
  try {
    const visitor = await other.newPage();
    await visitor.goto(`http://127.0.0.1:3100/projects/${id}`);
    await expect(visitor.getByRole('heading', { name: 'Timeline test' })).toBeVisible();
    await expect(visitor.getByRole('heading', { name: '개발 타임라인' })).toHaveCount(0);
  } finally {
    await other.close();
  }
});
