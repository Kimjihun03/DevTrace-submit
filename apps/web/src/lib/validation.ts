export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function requestOrigin(request: Request) {
  const configured = process.env.APP_ORIGIN?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.origin !== configured || !['http:', 'https:'].includes(url.protocol)) throw new Error();
      return url.origin;
    } catch { throw new HttpError(503, 'CONFIG', '사이트 주소 설정을 확인해 주세요.'); }
  }
  const url = new URL(request.url);
  const host = request.headers.get('host');
  // Next may normalize loopback request.url to localhost while browsers use 127.0.0.1.
  if (host && /^(localhost|127\.0\.0\.1)(:[0-9]{1,5})?$/.test(host)) return `${url.protocol}//${host}`;
  return url.origin;
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get('origin') !== requestOrigin(request)) {
    throw new HttpError(403, 'ORIGIN', '같은 사이트에서 다시 요청해 주세요.');
  }
  return readJsonBody(request, 32768);
}

export async function readJsonBody(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' || request.headers.has('content-encoding')) {
    throw new HttpError(415, 'CONTENT_TYPE', 'JSON 요청만 지원합니다.');
  }
  try {
    const bytes = await readBodyBytes(request, maxBytes);
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'BODY', '입력값을 확인해 주세요.');
  }
}

export async function readBodyBytes(request: Request, maxBytes: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'BODY', '입력값을 확인해 주세요.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, 'TOO_LARGE', '입력이 너무 큽니다.');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'BODY', '입력값을 확인해 주세요.');
  } finally { reader.releaseLock(); }
}

function fields(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).some(key => !allowed.includes(key))) throw new HttpError(400, 'FIELDS', '지원하지 않는 입력 항목입니다.');
}
function text(value: unknown, max: number, min = 0): string {
  if (typeof value !== 'string' || value.length < min || value.length > max || value.includes('\0')) {
    throw new HttpError(400, 'INPUT', '입력 길이와 내용을 확인해 주세요.');
  }
  return value;
}
export function credentials(value: Record<string, unknown>, signup: boolean) {
  fields(value, ['email', 'password']);
  const email = text(value.email, 254, 3).trim();
  const password = text(value.password, 128, signup ? 12 : 1);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'EMAIL', '이메일 주소를 확인해 주세요.');
  return { email, password };
}
export const statuses = ['planning', 'developing', 'testing', 'released', 'paused'] as const;
export const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function projectInput(value: Record<string, unknown>) {
  fields(value, ['request_id', 'name', 'description', 'genre', 'status', 'visibility', 'overview_consent_version']);
  if (value.overview_consent_version !== undefined && typeof value.overview_consent_version !== 'string') {
    throw new HttpError(400, 'CONSENT', '공개 동의 내용을 확인해 주세요.');
  }
  const name = text(value.name, 100, 1).trim();
  const description = text(value.description, 5000);
  const genre = text(value.genre, 80);
  const status = text(value.status, 20, 1);
  const visibility = text(value.visibility, 10, 1);
  if (!name || !uuid(value.request_id) || !statuses.some(item => item === status) || !['private', 'public'].includes(visibility)) {
    throw new HttpError(400, 'PROJECT', '프로젝트 입력값을 확인해 주세요.');
  }
  return { request_id: value.request_id, name, description, genre, status, visibility, overviewConsentVersion: value.overview_consent_version };
}
