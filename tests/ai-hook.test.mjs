import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordTurn } from '../integrations/ai/record-turn.mjs';

test('AI hook sends a single event UUID and preserves it when retrying', async () => {
  const attempts = [];
  assert.equal(await recordTurn('http://127.0.0.1:3000', 'dt_ai_' + 'a'.repeat(43), async (url, request) => {
    assert.equal(url.pathname, '/api/v1/ai-events');
    assert.equal(request.redirect, 'error');
    attempts.push(request.body);
    if (attempts.length === 1) throw Error('response lost');
    return Response.json({ accepted: false });
  }), true);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0], attempts[1]);
  assert.deepEqual(Object.keys(JSON.parse(attempts[0])), ['event_id']);
});
