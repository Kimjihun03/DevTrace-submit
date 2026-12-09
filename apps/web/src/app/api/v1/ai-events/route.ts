import { createHash } from 'node:crypto';
import { failure, json } from '@/lib/http';
import { createServiceClient } from '@/lib/supabase/server';
import { HttpError, readJsonBody, uuid } from '@/lib/validation';

export async function POST(request: Request) {
  try {
    const token = /^Bearer (dt_ai_[A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1];
    if (!token) throw new HttpError(401, 'TOKEN', 'AI 도구 연동 토큰을 확인해 주세요.');
    const input = await readJsonBody(request, 1024);
    if (Object.keys(input).length !== 1 || !uuid(input.event_id)) throw new HttpError(400, 'INPUT', '이벤트 ID를 확인해 주세요.');
    const { data, error } = await createServiceClient().rpc('ingest_ai_tool_event', {
      p_hash: createHash('sha256').update(token).digest('hex'), p_event: input.event_id,
    });
    if (error?.code === 'PT401') throw new HttpError(401, 'TOKEN', 'AI 도구 연동 토큰을 확인해 주세요.');
    if (error?.code === 'PT429') throw new HttpError(429, 'RATE_LIMIT', 'AI 활동 수집 한도에 도달했습니다.');
    if (error) throw new HttpError(503, 'DATABASE', 'AI 활동을 저장하지 못했습니다.');
    return json({ accepted: data === true });
  } catch (error) { return failure(error); }
}
