import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { HttpError, uuid } from '@/lib/validation';

export const devlogFields = 'id,title,body,visibility,author_kind,published_at';
export type Devlog = {
  id: string; title: string; body: string; visibility: 'private' | 'public'; author_kind: string; published_at: string | null;
};

export type DevlogState = 'published' | 'draft' | 'scheduled';
const pageSize = 50;

function validCursorTime(value: string) {
  // PostgreSQL accepts numeric offsets through ±15:59.
  const timestamp = /^(\d{4}-\d{2}-(\d{2}))T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-5]):[0-5]\d)$/.exec(value);
  if (!timestamp || timestamp[1].startsWith('0000') || !Number.isFinite(Date.parse(value))) return false;
  // Date.parse can roll an invalid day into the next month. Keep the original SQL precision.
  return new Date(timestamp[1]).getUTCDate() === Number(timestamp[2]);
}

export async function listDevlogs(projectId: string, state: DevlogState, cursor?: unknown,
  client?: Awaited<ReturnType<typeof createClient>>) {
  const db = client ?? await createClient();
  const column = state === 'draft' ? 'created_at' : 'published_at';
  const now = new Date().toISOString();
  let query = db.from('devlogs').select(`${devlogFields},created_at`).eq('project_id', projectId)
    .eq('visibility', state === 'draft' ? 'private' : 'public');
  if (state === 'published') query = query.lte('published_at', now);
  if (state === 'scheduled') query = query.gt('published_at', now);
  if (cursor !== undefined && cursor !== null) {
    const [time, id, extra] = typeof cursor === 'string' ? cursor.split('/') : [];
    if (!time || !validCursorTime(time) || !uuid(id) || extra !== undefined) {
      throw new HttpError(400, 'CURSOR', '조회 위치를 확인해 주세요.');
    }
    query = query.or(`${column}.lt.${time},and(${column}.eq.${time},id.lt.${id})`);
  }
  const { data, error } = await query.order(column, { ascending: false }).order('id', { ascending: false }).limit(pageSize + 1);
  if (error) throw new HttpError(503, 'DATABASE', '개발 일지를 불러오지 못했습니다.');
  const rows = data.slice(0, pageSize);
  const last = rows.at(-1);
  return {
    devlogs: rows.map(({ id, title, body, visibility, author_kind, published_at }): Devlog =>
      ({ id, title, body, visibility, author_kind, published_at })),
    next_cursor: data.length > pageSize && last ? `${last[column]}/${last.id}` : null,
  };
}

export async function listSelectableEvents(projectId: string, isDemo = false) {
  const client = await createClient();
  const { data, error } = await client.from(isDemo ? 'demo_events' : 'development_events').select('id,kind,occurred_at')
    .eq('project_id', projectId).eq('source', isDemo ? 'simulation' : 'system_auto')
    .order(isDemo ? 'occurred_at' : 'received_at', { ascending: false }).order('id', { ascending: false }).limit(50);
  if (error) throw new HttpError(503, 'DATABASE', '선택할 개발 기록을 불러오지 못했습니다.');
  return data;
}

export function devlogWriteError(code: string) {
  if (code === 'PT404') return new HttpError(404, 'NOT_FOUND', '프로젝트 또는 개발 일지를 찾을 수 없습니다.');
  if (code === 'PT400') return new HttpError(400, 'INPUT', '일지 내용과 선택한 기록을 확인해 주세요.');
  if (code === 'PT409') return new HttpError(409, 'CONFLICT', '이미 사용한 초안 요청입니다. 초안 목록을 확인해 주세요.');
  if (code === 'PT422') return new HttpError(422, 'CONSENT', '기본 개발 현황 공개에 동의한 공개 프로젝트에서 발행할 수 있습니다.');
  return new HttpError(503, 'DATABASE', '개발 일지 변경을 저장하지 못했습니다.');
}
