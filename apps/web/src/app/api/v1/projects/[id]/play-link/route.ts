import { createClient, requireUser } from '@/lib/supabase/server';
import { failure, json } from '@/lib/http';
import { HttpError, readJson, uuid } from '@/lib/validation';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!uuid(id)) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
    const input = await readJson(request);
    if (Object.keys(input).length !== 1 || typeof input.url !== 'string' || input.url.length > 2000)
      throw new HttpError(400, 'INPUT', '게임 링크를 확인해 주세요.');
    let stored = null;
    const value = input.url.trim();
    if (value) {
      const link = URL.canParse(value) ? new URL(value) : null;
      if (!link || link.protocol !== 'https:' || link.username || link.password || !link.hostname.includes('.') || link.href.length > 2000)
        throw new HttpError(400, 'INPUT', '인증 정보가 없는 HTTPS 게임 링크를 입력해 주세요.');
      stored = link.href;
    }
    const client = await createClient();
    const user = await requireUser(client);
    const { data, error } = await client.from('projects').update({ game_url: stored })
      .eq('id', id).eq('owner_id', user.id).select('id').maybeSingle();
    if (error) throw new HttpError(503, 'DATABASE', '게임 링크를 저장하지 못했습니다.');
    if (!data) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
    return json({ url: stored });
  } catch (error) { return failure(error); }
}
