import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Read a response summary only. Never pass the access token to this check.
const { status, code, expiredMessage } = JSON.parse(readFileSync(0, 'utf8'));
assert.equal(status, 401, 'The Data API must reject the request');
assert.ok(['PGRST301', 'PGRST303'].includes(code), 'Expected a PostgREST JWT error');
assert.equal(expiredMessage, true, 'The response must explicitly indicate expiration');
console.log('PASS: PostgREST rejected the expired access token');
