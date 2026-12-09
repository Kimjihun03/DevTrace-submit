import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countSelectedEvents, createGeminiProvider } from '../apps/web/src/lib/ai/gemini.ts';

test('Gemini sees only counts and cannot add unobserved claims', async () => {
  const counts = countSelectedEvents([{ kind: 'script.changed', id: 'private-id', filename: 'never-send.cs' }]);
  const provider = createGeminiProvider('synthetic-key', async (url, request) => {
    assert.match(url, /generativelanguage\.googleapis\.com/);
    const body = JSON.parse(request.body);
    assert.match(url, /\/gemini-3\.5-flash-lite:generateContent$/);
    assert.deepEqual(body.generationConfig.responseJsonSchema, {
      type: 'array', minItems: 1, maxItems: 1, items: { type: 'string', enum: ['script.changed'] },
    });
    assert.deepEqual(JSON.parse(body.contents[0].parts[0].text), { 'script.changed': 1 });
    assert.doesNotMatch(request.body, /private-id|never-send|synthetic-key/);
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [
      { text: 'internal thought', thought: true }, { text: '["script.' }, { text: 'changed"]' },
    ] } }] });
  });
  assert.deepEqual(await provider(counts), ['script.changed']);
  const bad = createGeminiProvider('synthetic-key', async () =>
    Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '["build.completed"]' }] } }] }));
  await assert.rejects(bad(counts), { code: 'PROVIDER_RESPONSE' });
});

test('Gemini HTTP rejections preserve retry hints and never expose upstream text', async () => {
  const overloaded = createGeminiProvider('synthetic-key', async () =>
    Response.json({ error: { message: 'untrusted upstream text' } }, { status: 503 }));
  await assert.rejects(overloaded({ 'script.changed': 1 }), {
    code: 'PROVIDER_UNAVAILABLE', status: 503, upstreamStatus: 503, retryAfter: 60,
    message: 'Gemini 서비스가 일시적으로 요청을 처리하지 못했습니다.',
  });
  const limited = createGeminiProvider('synthetic-key', async () => Response.json({
    error: { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '12.5s' }] },
  }, { status: 429 }));
  await assert.rejects(limited({ 'script.changed': 1 }), {
    code: 'PROVIDER_RATE_LIMIT', status: 429, upstreamStatus: 429, retryAfter: 13,
  });
  const withHeader = createGeminiProvider('synthetic-key', async () =>
    new Response(null, { status: 429, headers: { 'Retry-After': '120' } }));
  await assert.rejects(withHeader({ 'script.changed': 1 }), { code: 'PROVIDER_RATE_LIMIT', retryAfter: 120 });
  const noHint = createGeminiProvider('synthetic-key', async () => new Response(null, { status: 429 }));
  await assert.rejects(noHint({ 'script.changed': 1 }), { code: 'PROVIDER_RATE_LIMIT', retryAfter: null });
});

test('Gemini timeouts and incomplete or malformed successful responses stay distinct', async () => {
  const timedOut = createGeminiProvider('synthetic-key', async () => {
    throw new DOMException('synthetic timeout', 'TimeoutError');
  });
  await assert.rejects(timedOut({ 'script.changed': 1 }), { code: 'PROVIDER_TIMEOUT' });
  for (const response of [
    new Response('not JSON'),
    Response.json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '["script.changed"]' }] } }] }),
    Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '[' }] } }] }),
  ]) {
    const provider = createGeminiProvider('synthetic-key', async () => response);
    await assert.rejects(provider({ 'script.changed': 1 }), { code: 'PROVIDER_RESPONSE', upstreamStatus: 200 });
  }
});
