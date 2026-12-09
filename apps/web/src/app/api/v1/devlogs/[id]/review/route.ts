import { devlogFields, devlogWriteError } from '@/lib/devlogs';
import { failure, json } from '@/lib/http';
import { createClient, requireUser } from '@/lib/supabase/server';
import { HttpError, readJson, uuid } from '@/lib/validation';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!uuid(id)) throw new HttpError(404, 'NOT_FOUND', '개발 일지를 찾을 수 없습니다.');
    const input = await readJson(request);
    if (Object.keys(input).length !== 4 || typeof input.publish !== 'boolean' || input.reviewed !== input.publish
      || typeof input.title !== 'string' || !input.title.trim() || input.title.length > 160
      || typeof input.body !== 'string' || !input.body.trim() || input.body.length > 5000
      || input.title.includes('\0') || input.body.includes('\0')) {
      throw new HttpError(400, 'INPUT', '검토한 제목과 내용을 확인해 주세요.');
    }
    const client = await createClient();
    await requireUser(client);
    const { data, error } = await client.rpc('review_ai_devlog', {
      p_id: id, p_title: input.title.trim(), p_body: input.body.trim(), p_publish: input.publish,
    }).select(devlogFields).single();
    if (error) throw devlogWriteError(error.code);
    return json({ devlog: data });
  } catch (error) { return failure(error); }
}
