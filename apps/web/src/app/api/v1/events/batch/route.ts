import { createHash, randomUUID } from 'node:crypto';
import { json } from '@/lib/http';
import { parseEventBatch } from '@/lib/events/batch';
import { createServiceClient } from '@/lib/supabase/server';
import { HttpError, readJsonBody } from '@/lib/validation';

export async function POST(request: Request) {
  try {
    const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
    if (!token || !/^dt_unity_[A-Za-z0-9_-]{43}$/.test(token)) throw new HttpError(401, 'TOKEN', 'Unity 연동 토큰을 확인해 주세요.');
    const events = parseEventBatch(await readJsonBody(request, 65536));
    const db = createServiceClient();
    const { data, error } = await db.rpc('ingest_unity_batch', {
      p_token_hash: createHash('sha256').update(token).digest('hex'), p_events: events,
    });
    if (error?.code === 'PT401') throw new HttpError(401, 'TOKEN', 'Unity 연동 토큰을 확인해 주세요.');
    if (error?.code === 'PT429') throw new HttpError(429, 'RATE_LIMIT', '전송 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.');
    if (error?.code === 'PT400') throw new HttpError(400, 'BATCH', '이벤트 형식이나 발생 시각을 확인해 주세요.');
    if (error || !data) throw new HttpError(503, 'UNAVAILABLE', '이벤트를 저장하지 못했습니다. 잠시 후 같은 ID로 다시 시도해 주세요.');
    if (data.conflict === true) throw new HttpError(409, 'EVENT_CONFLICT', '같은 이벤트 ID를 다른 내용으로 전송했습니다.');
    return json({ accepted: data.accepted, duplicates: data.duplicates });
  } catch (error) {
    const result = error instanceof HttpError ? error : new HttpError(503, 'UNAVAILABLE', '연결을 확인하고 다시 시도해 주세요.');
    return json({ error: { code: result.code, message: result.message, request_id: randomUUID() } }, result.status);
  }
}
