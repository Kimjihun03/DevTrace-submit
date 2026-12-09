import { HttpError } from './validation';
export function json(body: unknown, status = 200, retryAfter = status === 429 ? 60 : null) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'Vary': 'Cookie' });
  if (retryAfter !== null) headers.set('Retry-After', String(retryAfter));
  return Response.json(body, { status, headers });
}
export function failure(error: unknown, retryAfter?: number | null) {
  return error instanceof HttpError
    ? json({ error: { code: error.code, message: error.message } }, error.status, retryAfter)
    : json({ error: { code: 'UNAVAILABLE', message: '연결을 확인한 후 다시 시도해 주세요.' } }, 503);
}
