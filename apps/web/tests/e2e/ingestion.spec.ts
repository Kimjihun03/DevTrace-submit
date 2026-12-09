import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('Unity intake enforces scope and distinguishes retries from conflicts', async ({ request, page }) => {
  await request.post('http://127.0.0.1:54329/__test/reset');
  const headers = { Origin: 'http://127.0.0.1:3100' };
  expect((await request.post('/api/auth/login', { headers, data: { email: 'a@example.test', password: 'simulation-password' } })).status()).toBe(200);
  const created = await request.post('/api/v1/projects', { headers, data: { request_id: randomUUID(), name: 'Unity batch', description: '', genre: '', status: 'planning', visibility: 'private' } });
  expect(created.status()).toBe(201);
  const path = `/api/v1/projects/${(await created.json()).project.id}/connections`;
  const issued = await request.post(path, { headers, data: { request_id: randomUUID() } });
  expect(issued.status()).toBe(201);
  const { token, connection } = await issued.json();
  const event = { event_id: randomUUID(), kind: 'script.changed', occurred_at: new Date().toISOString() };
  const post = (events: unknown[], bearer: string | null = token) => page.request.post('/api/v1/events/batch', {
    headers: bearer ? { Authorization: `Bearer ${bearer}` } : {}, data: { schema_version: 1, events },
  });

  expect((await post([event], null)).status()).toBe(401);
  expect((await post([event], 'dt_unity_' + 'a'.repeat(43))).status()).toBe(401);
  expect((await post([event], 'dt_demo_' + 'a'.repeat(43))).status()).toBe(401);
  expect((await post([{ ...event, source: 'simulation' }])).status()).toBe(400);
  expect((await post([{ ...event, project_id: randomUUID() }])).status()).toBe(400);
  expect((await post([{ ...event, connection_id: randomUUID() }])).status()).toBe(400);
  expect((await post([{ ...event, received_at: event.occurred_at }])).status()).toBe(400);
  expect((await post([{ ...event, kind: 'build.completed' }])).status()).toBe(400);
  expect((await post([{ ...event, code: 'synthetic source' }])).status()).toBe(400);
  expect((await post([{ ...event, event_id: 'not-a-uuid' }])).status()).toBe(400);
  expect((await post([])).status()).toBe(400);
  expect((await post(Array(51).fill(event))).status()).toBe(400);
  expect((await post([{ ...event, kind: 'x'.repeat(65536) }])).status()).toBe(413);
  expect((await post([{ ...event, occurred_at: '2000-01-01T00:00:00Z' }])).status()).toBe(400);
  expect((await post([{ ...event, occurred_at: new Date(Date.now() + 600_000).toISOString() }])).status()).toBe(400);

  const first = await post([event]);
  expect(first.status()).toBe(200);
  expect(await first.json()).toEqual({ accepted: [event.event_id], duplicates: [] });
  expect(await (await post([event])).json()).toEqual({ accepted: [], duplicates: [event.event_id] });

  const asset_ref = randomUUID();
  const change = { ...event, event_id: randomUUID(), asset_ref };
  const observation = { ...change, event_id: randomUUID(), kind: 'script.content_revisited' };
  expect((await post([{ ...observation, asset_ref: undefined }])).status()).toBe(400);
  expect((await post([{ ...observation, content_hash: 'local-only' }])).status()).toBe(400);
  expect((await post([{ ...observation, asset_ref: 'not-a-uuid' }])).status()).toBe(400);
  const pairIds = [change.event_id, observation.event_id];
  expect(await (await post([change, observation])).json()).toEqual({ accepted: pairIds, duplicates: [] });
  expect(await (await post([change, observation])).json()).toEqual({ accepted: [], duplicates: pairIds });

  const pending = { ...event, event_id: randomUUID() };
  const conflict = await post([pending, { ...event, kind: 'play.entered' }]);
  expect(conflict.status()).toBe(409);
  expect(await (await post([pending])).json()).toEqual({ accepted: [pending.event_id], duplicates: [] });

  expect((await request.post('http://127.0.0.1:54329/__test/expire-connection', { data: { id: connection.id } })).status()).toBe(200);
  expect((await post([event])).status()).toBe(401);
  const replacement = await request.post(`${path}/${connection.id}/rotate`, { headers, data: { request_id: randomUUID() } });
  expect(replacement.status()).toBe(201);
  const fresh = await replacement.json();
  expect((await post([event], fresh.token)).status()).toBe(200);
  expect((await request.delete(`${path}/${fresh.connection.id}`, { headers })).status()).toBe(204);
  expect((await post([event], fresh.token)).status()).toBe(401);
  expect((await request.delete(`${path}/${connection.id}`, { headers })).status()).toBe(204);
  expect((await post([event])).status()).toBe(401);
});
