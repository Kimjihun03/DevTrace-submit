import assert from 'node:assert/strict';
import test from 'node:test';
import { credentials, projectInput, readJson, uuid, HttpError } from '../apps/web/src/lib/validation.ts';

const origin = 'http://localhost:3000';
const req = (body, headers = {}) => new Request(`${origin}/api`, { method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers }, body });
test('mutations reject foreign or absent Origin and non JSON', async () => {
  await assert.rejects(readJson(req('{}', { origin: 'https://evil.example' })), e => e.status === 403);
  await assert.rejects(readJson(req('{}', { origin: '' })), e => e.status === 403);
  await assert.rejects(readJson(req('{}', { 'content-type': 'text/plain' })), e => e.status === 415);
});
test('local browser Host survives Next internal hostname normalization', async () => {
  const request = new Request('http://localhost:3100/api', { method: 'POST', headers: { origin: 'http://127.0.0.1:3100', host: '127.0.0.1:3100', 'content-type': 'application/json' }, body: '{}' });
  assert.deepEqual(await readJson(request), {});
});
test('stream size is checked without trusting Content-Length', async () => {
  await assert.rejects(readJson(req(JSON.stringify({ x: 'a'.repeat(32768) }), { 'content-length': '1' })), e => e.status === 413);
  await assert.rejects(readJson(req('{')), e => e.status === 400);
  await assert.rejects(readJson(req('null')), e => e.status === 400);
  assert.deepEqual(await readJson(req('{"ok":true}')), { ok: true });
});
test('credentials enforce email and password lengths without trimming passwords', () => {
  assert.deepEqual(credentials({ email: ' a@example.com ', password: ' 1234567890 ' }, true), { email: 'a@example.com', password: ' 1234567890 ' });
  for (const value of [{ email: 'bad', password: '123456789012' }, { email: 'a@b.co', password: 'short' }, { email: 'a@b.co', password: 'x'.repeat(129) }, { email: 'a@b.co', password: '123456789012', owner_id: 'x' }]) assert.throws(() => credentials(value, true), HttpError);
});
test('project inputs reject spoofed ownership, invalid enums and oversized values', () => {
  const input = { request_id: '35e4f020-6813-4f55-bcf7-9fe7a157aa21', name: ' Game ', description: '', genre: '', status: 'planning', visibility: 'private' };
  assert.equal(projectInput(input).name, 'Game');
  for (const change of [{owner_id:'x'}, {name:' '}, {name:'x'.repeat(101)}, {description:'x'.repeat(5001)}, {genre:'x'.repeat(81)}, {status:'invalid'}, {visibility:'secret'}, {request_id:'bad'}]) assert.throws(() => projectInput({...input,...change}), HttpError);
  assert.equal(uuid(input.request_id), true);
  assert.equal(uuid('x"),or(owner_id.eq.x)'), false);
});
