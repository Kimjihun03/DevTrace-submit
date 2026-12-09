import { createClient, requireUser, verifiedUser } from '@/lib/supabase/server';
import { failure, json } from '@/lib/http';
import { HttpError, readJson, uuid } from '@/lib/validation';
import { readCommunity } from '@/app/projects/[id]/community';
import { publicPreviewClient } from '@/app/projects/[id]/public-preview-client';

const actions = ['follow', 'unfollow', 'comment', 'edit', 'remove', 'feedback'];

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const search = new URL(request.url).searchParams;
    const devlog = search.get('devlog');
    const notFound = () => new HttpError(404, 'NOT_FOUND', '공개된 일지 댓글을 찾을 수 없습니다.');
    if (!uuid(id) || !uuid(devlog)) throw notFound();
    let client = publicPreviewClient();
    if (search.get('view') !== 'public') {
      const sessionClient = await createClient();
      if (await verifiedUser(sessionClient)) client = sessionClient;
    }
    const state = await readCommunity(id, devlog, client);
    if (!state) throw notFound();
    return json(state);
  } catch (error) { return failure(error); }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { action, devlog, message, body, ...extra } = await readJson(request);
    if (!uuid(id) || typeof action !== 'string' || !actions.includes(action) || Object.keys(extra).length ||
        (devlog !== undefined && !uuid(devlog)) || (message !== undefined && !uuid(message)) ||
        (body !== undefined && (typeof body !== 'string' || !body.trim() || body.length > 1000 || body.includes('\0')))) {
      throw new HttpError(400, 'INPUT', '입력 내용을 확인해 주세요.');
    }
    const client = await createClient();
    await requireUser(client);
    const { error } = await client.rpc('change_community', {
      p_project: id, p_action: action, p_devlog: devlog ?? null, p_message: message ?? null, p_body: body ?? null,
    });
    if (error?.code === 'PT429') throw new HttpError(429, 'RATE_LIMIT', '요청이 많습니다. 잠시 후 다시 시도해 주세요.');
    if (error?.code === 'P0002') throw new HttpError(404, 'NOT_FOUND', '대상을 찾을 수 없거나 변경할 권한이 없습니다.');
    if (error?.code === '22023') throw new HttpError(400, 'INPUT', '입력 내용을 확인해 주세요.');
    if (error) throw new HttpError(503, 'DATABASE', '요청을 저장하지 못했습니다. 다시 시도해 주세요.');
    return json({ ok: true });
  } catch (error) { return failure(error); }
}
