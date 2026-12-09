import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export async function recordTurn(origin, token, send = fetch) {
  const url = new URL(origin);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/'
    || !(url.protocol === 'https:' || url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) {
    throw new Error('Invalid DevTrace origin');
  }
  if (!/^dt_ai_[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid DevTrace AI token');
  const body = JSON.stringify({ event_id: randomUUID() });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await send(new URL('/api/v1/ai-events', url), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(2500),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body,
      });
      if (result.ok || result.status < 500) return result.ok;
    } catch { /* Retry once using the same event ID. */ }
  }
  return false;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // The hook payload can contain conversational data. Drain it without parsing or storing it.
  process.stdin.resume();
  try {
    if (process.env.DEVTRACE_URL && process.env.DEVTRACE_AI_TOKEN) {
      await recordTurn(process.env.DEVTRACE_URL, process.env.DEVTRACE_AI_TOKEN);
    }
  } catch { /* A DevTrace connection failure must not interrupt the tool. */ }
  process.stdout.write('{}\n');
}
