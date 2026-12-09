import { countSelectedEvents, createGeminiProvider, GeminiError } from '@/lib/ai/gemini';
import { devlogFields, devlogWriteError } from '@/lib/devlogs';
import { eventLabels } from '@/lib/events/timeline';
import { failure, json } from '@/lib/http';
import { createClient, createServiceClient, requireUser } from '@/lib/supabase/server';
import { HttpError, readJson, uuid } from '@/lib/validation';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!uuid(id)) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
    const input = await readJson(request);
    if (input.consent !== 'gemini-counts-v1' || Object.keys(input).length !== 2
      || !Array.isArray(input.event_ids) || input.event_ids.length < 1 || input.event_ids.length > 50
      || !input.event_ids.every(uuid) || new Set(input.event_ids).size !== input.event_ids.length) {
      throw new HttpError(400, 'INPUT', '기록을 선택하고 Gemini 전송에 동의해 주세요.');
    }
    const client = await createClient();
    const user = await requireUser(client);
    const { data: project, error: projectError } = await client.from('projects').select('id')
      .eq('id', id).eq('owner_id', user.id).eq('is_demo', false).maybeSingle();
    if (projectError) throw devlogWriteError(projectError.code);
    if (!project) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key || process.env.DEVTRACE_GEMINI_FREE_TIER !== 'true') {
      throw new HttpError(503, 'PROVIDER', 'Gemini 무료 프로젝트 설정이 필요합니다.');
    }
    const { data: events, error } = await client.from('development_events').select('kind')
      .eq('project_id', id).eq('source', 'system_auto').in('id', input.event_ids);
    if (error) throw devlogWriteError(error.code);
    if (events.length !== input.event_ids.length) throw new HttpError(400, 'INPUT', '선택한 개발 기록을 확인해 주세요.');
    const counts = countSelectedEvents(events);
    if (Object.values(counts).reduce((sum, count) => sum + count, 0) !== events.length)
      throw new HttpError(400, 'INPUT', '지원하는 이벤트를 선택해 주세요.');
    const service = createServiceClient();
    const quota = await service.rpc('reserve_ai_devlog_request', { p_actor: user.id });
    if (quota.error?.code === 'PT429') {
      const now = new Date();
      const reset = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
      return failure(new HttpError(429, 'RATE_LIMIT',
        'DevTrace의 AI 초안 일일 시도 한도(3회)에 도달했습니다. 한도는 00:00 UTC에 초기화됩니다.'),
      Math.ceil((reset - now.getTime()) / 1000));
    }
    if (quota.error) throw devlogWriteError(quota.error.code);
    const order = await createGeminiProvider(key)(counts);
    const body = order.map(kind => `${eventLabels[kind]} · ${counts[kind]}건`).join('\n');
    const saved = await service.from('devlogs').insert({
      project_id: id, title: '관측된 개발 활동', body, author_kind: 'ai_summary', visibility: 'private',
    }).select(devlogFields).single();
    if (saved.error) throw devlogWriteError(saved.error.code);
    return json({ devlog: saved.data }, 201);
  } catch (error) {
    if (error instanceof GeminiError) {
      console.warn('Gemini draft request failed', { code: error.code, upstreamStatus: error.upstreamStatus });
      const missingHint = error.code === 'PROVIDER_RATE_LIMIT' && error.retryAfter === null
        ? ' Gemini가 재시도 가능 시간을 제공하지 않았습니다.' : '';
      return failure(new HttpError(error.status, error.code,
        `${error.message}${missingHint} 이 시도는 DevTrace 일일 한도에 포함됩니다.`), error.retryAfter);
    }
    return failure(error);
  }
}
