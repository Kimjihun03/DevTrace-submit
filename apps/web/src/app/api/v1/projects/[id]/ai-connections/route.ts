import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { failure, json } from '@/lib/http';
import { createClient, createServiceClient, requireUser } from '@/lib/supabase/server';
import { HttpError, readJson, uuid } from '@/lib/validation';

async function update(request: Request, projectId: string, revoke: boolean) {
  try {
    if (!uuid(projectId)) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
    const input = await readJson(request);
    const tool = input.tool === 'codex' || input.tool === 'claude_code' ? input.tool : null;
    if (Object.keys(input).length !== 1 || (revoke ? !uuid(input.id) : !tool)) throw new HttpError(400, 'INPUT', 'AI 도구 연결 요청을 확인해 주세요.');
    const user = await requireUser(await createClient());
    const token = revoke ? null : 'dt_ai_' + randomBytes(32).toString('base64url');
    const { error } = await createServiceClient().rpc('manage_ai_connection', {
      p_actor: user.id, p_project: projectId, p_id: revoke ? input.id : randomUUID(), p_tool: tool,
      p_hash: token ? createHash('sha256').update(token).digest('hex') : null,
    });
    if (error?.code === 'PT404') throw new HttpError(404, 'NOT_FOUND', '연결 또는 프로젝트를 찾을 수 없습니다.');
    if (error?.code === 'PT429') throw new HttpError(429, 'RATE_LIMIT', 'AI 연결 한도에 도달했습니다.');
    if (error) throw new HttpError(503, 'DATABASE', 'AI 연결을 변경하지 못했습니다.');
    return json({ token }, revoke ? 200 : 201);
  } catch (error) { return failure(error); }
}

type Context = { params: Promise<{ id: string }> };
export async function POST(request: Request, { params }: Context) { return update(request, (await params).id, false); }
export async function DELETE(request: Request, { params }: Context) { return update(request, (await params).id, true); }
