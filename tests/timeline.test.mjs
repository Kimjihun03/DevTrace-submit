import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeEvents } from '../apps/web/src/lib/events/timeline.ts';

test('overlapping query and live batches merge by row ID in database cursor order', () => {
  const event = (id, received_at) => ({ id, received_at, occurred_at: received_at, kind: 'script.changed', source: 'system_auto' });
  const early = event('z', '2026-12-07T00:00:00.123001+00:00');
  const late = event('a', '2026-12-07T00:00:00.123002Z');
  const tie = event('b', '2026-12-07T00:00:00.123002+00:00');
  assert.deepEqual(mergeEvents([late, early], [tie, late]), [tie, late, early]);
  assert.deepEqual(mergeEvents([tie, late, early], [early, tie]), [tie, late, early]);
});
