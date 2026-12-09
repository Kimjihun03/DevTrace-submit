import { HttpError, readJson, uuid } from '@/lib/validation';
import { createClient, createServiceClient, requireUser } from '@/lib/supabase/server';
import { failure, json } from '@/lib/http';
import { projectFields } from '@/lib/projects';

export async function POST(request: Request) {
  try {
    if (process.env.DEVTRACE_DEMO_ENABLED !== 'true') throw new HttpError(404, 'NOT_FOUND', '데모를 사용할 수 없습니다.');
    const input = await readJson(request);
    const actor = await requireUser(await createClient());
    const service = createServiceClient();
    if (Object.keys(input).length === 1 && uuid(input.request_id)) {
      const { data, error } = await service.rpc('create_demo_project', { p_actor: actor.id, p_request: input.request_id })
        .select(projectFields).single();
      if (!error) return json({ project: data }, 201);
      throw demoError(error.code);
    }
    if (Object.keys(input).length !== 3 || !uuid(input.project_id) || !uuid(input.event_id)
      || !['script.changed', 'play.entered', 'play.exited'].some(kind => kind === input.kind)) {
      throw new HttpError(400, 'INPUT', '데모 요청을 확인해 주세요.');
    }
    const { data, error } = await service.rpc('simulate_demo_event', {
      p_actor: actor.id, p_project: input.project_id, p_event: input.event_id, p_kind: input.kind,
    }).single();
    if (error) throw demoError(error.code);
    return json({ event: data }, 201);
  } catch (error) { return failure(error); }
}

function demoError(code: string) {
  if (code === 'PT404') return new HttpError(404, 'NOT_FOUND', '데모 프로젝트를 찾을 수 없습니다.');
  if (code === 'PT409') return new HttpError(409, 'CONFLICT', '이미 다른 데모 요청에 사용한 ID입니다.');
  if (code === 'PT429') return new HttpError(429, 'RATE_LIMIT', '데모 요청 한도에 도달했습니다.');
  return new HttpError(503, 'DATABASE', '데모 요청을 저장하지 못했습니다.');
}
