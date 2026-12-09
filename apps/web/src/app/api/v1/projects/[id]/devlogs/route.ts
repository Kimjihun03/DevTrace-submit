import { devlogFields, devlogWriteError, listDevlogs } from '@/lib/devlogs';
import { failure, json } from '@/lib/http';
import { getProject } from '@/lib/projects';
import { createClient, requireUser } from '@/lib/supabase/server';
import { HttpError, readJson, uuid } from '@/lib/validation';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { project, isOwner } = await getProject((await params).id);
    const search = new URL(request.url).searchParams;
    const state = search.get('state') ?? 'published';
    if (state !== 'published' && state !== 'draft' && state !== 'scheduled') {
      throw new HttpError(400, 'INPUT', '일지 상태를 확인해 주세요.');
    }
    if (state !== 'published' && !isOwner) throw new HttpError(404, 'NOT_FOUND', '개발 일지를 찾을 수 없습니다.');
    return json(await listDevlogs(project.id, state, search.get('cursor')));
  } catch (error) { return failure(error); }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!uuid(id)) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
    const input = await readJson(request);
    if (Object.keys(input).some(key => !['request_id', 'title', 'body', 'event_ids'].includes(key))
      || !uuid(input.request_id) || typeof input.title !== 'string' || typeof input.body !== 'string'
      || !input.title.trim() || input.title.trim().length > 160 || !input.body.trim() || input.body.trim().length > 5000
      || input.title.includes('\0') || input.body.includes('\0')
      || !Array.isArray(input.event_ids) || input.event_ids.length > 50 || !input.event_ids.every(uuid)) {
      throw new HttpError(400, 'INPUT', '일지 내용과 선택한 기록을 확인해 주세요.');
    }
    const client = await createClient();
    await requireUser(client);
    const { data, error } = await client.rpc('create_devlog_draft', {
      p_project_id: id, p_id: input.request_id, p_title: input.title.trim(), p_body: input.body.trim(), p_event_ids: input.event_ids,
    }).select(devlogFields).single();
    if (error) throw devlogWriteError(error.code);
    return json({ devlog: data }, 201);
  } catch (error) { return failure(error); }
}
