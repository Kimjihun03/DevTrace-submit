import { failure, json } from '@/lib/http';
import { boardMutation, boardQuery } from '@/lib/project-board';
import { getProject } from '@/lib/projects';
import { readProjectBoard } from '@/lib/read-project-board';
import { createClient, requireUser } from '@/lib/supabase/server';
import { HttpError, readJson, uuid } from '@/lib/validation';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!uuid(id)) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
    const search = new URL(request.url).searchParams;
    const query = boardQuery(search.get('post'), search.get('type'), search.get('before'));
    const client = await createClient();
    await getProject(id, client);
    return json(await readProjectBoard(client, id, query));
  } catch (error) { return failure(error); }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!uuid(id)) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
    const input = boardMutation(await readJson(request));
    const client = await createClient();
    await requireUser(client);
    const { data, error } = await client.rpc('change_project_board', { p_project: id, ...input });
    if (error?.code === 'PT429') throw new HttpError(429, 'RATE_LIMIT', '요청이 많습니다. 잠시 후 다시 시도해 주세요.');
    if (error?.code === 'P0002') throw new HttpError(404, 'NOT_FOUND', '대상을 찾을 수 없거나 변경할 권한이 없습니다.');
    if (error?.code === '22023') throw new HttpError(400, 'INPUT', '게시글 또는 댓글 입력을 확인해 주세요.');
    if (error) throw new HttpError(503, 'DATABASE', '저장하지 못했습니다. 다시 시도해 주세요.');
    return json({ id: data }, input.p_action.startsWith('create_') ? 201 : 200);
  } catch (error) { return failure(error); }
}
