import { createHash, randomBytes } from 'node:crypto';
import { createClient, createServiceClient, requireUser } from '@/lib/supabase/server';
import { HttpError, readJson, requestOrigin, uuid } from '@/lib/validation';
import { failure, json } from '@/lib/http';

type Context = { params: Promise<{ id: string; action?: string[] }> };
type Operation = 'list' | 'issue' | 'rotate' | 'revoke';

async function handle(request: Request, { params }: Context) {
  try {
    const { id, action = [] } = await params;
    const connection = action[0];
    let operation: Operation;
    if (!action.length && request.method === 'GET') operation = 'list';
    else if (!action.length && request.method === 'POST') operation = 'issue';
    else if (action.length === 2 && action[1] === 'rotate' && request.method === 'POST') operation = 'rotate';
    else if (action.length === 1 && request.method === 'DELETE') operation = 'revoke';
    else throw new HttpError(404, 'NOT_FOUND', '연결을 찾을 수 없습니다.');
    if (!uuid(id) || (connection !== undefined && !uuid(connection))) throw new HttpError(404, 'NOT_FOUND', '연결을 찾을 수 없습니다.');

    let requestId: string | null = null;
    if (operation === 'issue' || operation === 'rotate') {
      const body = await readJson(request);
      if (Object.keys(body).length !== 1 || !uuid(body.request_id)) throw new HttpError(400, 'INPUT', '발급 요청을 확인해 주세요.');
      requestId = body.request_id;
    } else if (operation === 'revoke') {
      if (request.headers.get('origin') !== requestOrigin(request)) throw new HttpError(403, 'ORIGIN', '같은 사이트에서 다시 요청해 주세요.');
      // Next may provide an empty stream even for a bodyless DELETE.
      const reader = request.body?.getReader();
      if (reader) {
        try {
          if (!(await reader.read()).done) {
            await reader.cancel();
            throw new HttpError(400, 'INPUT', '폐기 요청에는 본문을 넣을 수 없습니다.');
          }
        } finally { reader.releaseLock(); }
      }
    }

    const userClient = await createClient();
    const user = await requireUser(userClient);
    const owned = await userClient.from('projects').select('id').eq('id', id).eq('owner_id', user.id).maybeSingle();
    if (owned.error) throw new HttpError(503, 'DATABASE', '프로젝트 소유권을 확인하지 못했습니다.');
    if (!owned.data) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');

    const admin = createServiceClient();
    const token = requestId ? `dt_unity_${randomBytes(32).toString('base64url')}` : null;
    const { data, error } = await admin.rpc('manage_unity_connections', {
      p_actor_id: user.id, p_project_id: id, p_operation: operation, p_connection_id: connection ?? null,
      p_request_id: requestId, p_token_hash: token ? createHash('sha256').update(token).digest('hex') : null,
    });
    if (error) {
      if (error.code === 'PT404') throw new HttpError(404, 'NOT_FOUND', '연결을 찾을 수 없습니다.');
      if (error.code === 'PT409') throw new HttpError(409, 'CONFLICT', '이미 처리된 요청일 수 있습니다. 목록을 확인해 주세요.');
      if (error.code === 'PT429') throw new HttpError(429, 'RATE_LIMIT', '발급 요청이 많습니다. 잠시 후 다시 시도해 주세요.');
      if (error.code === 'PT422') throw new HttpError(422, 'CONNECTION_LIMIT', '활성 연결이 10개입니다. 기존 연결을 폐기한 후 다시 시도해 주세요.');
      throw new HttpError(503, 'DATABASE', '연동을 처리하지 못했습니다. DB 적용 상태를 확인한 후 다시 시도해 주세요.');
    }
    if (operation === 'revoke') return new Response(null, { status: 204, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
    if (operation === 'list') return json({ connections: data });
    return json({ connection: data, token }, 201);
  } catch (error) { return failure(error); }
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
