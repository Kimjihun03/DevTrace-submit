import { devlogFields, devlogWriteError } from '@/lib/devlogs';
import { failure, json } from '@/lib/http';
import { createClient, requireUser } from '@/lib/supabase/server';
import { HttpError, readJson, uuid } from '@/lib/validation';

type Context = { params: Promise<{ id: string }> };

async function updatePublication(request: Request, { params }: Context, publish: boolean) {
  try {
    const { id } = await params;
    if (!uuid(id)) throw new HttpError(404, 'NOT_FOUND', '개발 일지를 찾을 수 없습니다.');
    const input = await readJson(request);
    if (Object.keys(input).length) throw new HttpError(400, 'INPUT', '지원하지 않는 입력 항목입니다.');
    const client = await createClient();
    await requireUser(client);
    const { data, error } = await client.rpc('set_devlog_publication', {
      p_id: id, p_publish: publish,
    }).select(devlogFields).single();
    if (error) throw devlogWriteError(error.code);
    return json({ devlog: data });
  } catch (error) { return failure(error); }
}

export function POST(request: Request, context: Context) { return updatePublication(request, context, true); }
export function DELETE(request: Request, context: Context) { return updatePublication(request, context, false); }
