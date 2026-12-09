import 'server-only';
import { createClient, verifiedUser } from './supabase/server';
import { HttpError, uuid } from './validation';
import { cookies } from 'next/headers';

export const projectFields = 'id,owner_id,name,description,genre,status,visibility,created_at,is_demo,game_url,cover_path';
type Client = Awaited<ReturnType<typeof createClient>>;
export type MyProjectFilter = 'all' | 'public' | 'private' | 'demo';

async function projectUser(client: Client) {
  const user = await verifiedUser(client);
  if (!user && (await cookies()).getAll().some(cookie => cookie.name.startsWith('sb-'))) {
    throw new HttpError(401, 'AUTH', '로그인이 필요합니다.');
  }
  return user;
}

export async function listProjects(scope: string | null, cursor: string | null) {
  if (scope && scope !== 'mine') throw new HttpError(400, 'SCOPE', '조회 범위를 확인해 주세요.');
  if (cursor && !uuid(cursor)) throw new HttpError(400, 'CURSOR', '조회 위치를 확인해 주세요.');
  const client = await createClient();
  const authenticated = await projectUser(client);
  if (scope === 'mine' && !authenticated) throw new HttpError(401, 'AUTH', '로그인이 필요합니다.');
  return readProjectPage(client, scope === 'mine' ? authenticated!.id : null, cursor);
}

export async function readProjectPage(client: Client, owner: string | null, cursor: string | null, filter: MyProjectFilter = 'all') {
  let query = client.from('projects').select(projectFields).order('id', { ascending: false }).limit(51);
  if (owner) query = query.eq('owner_id', owner);
  if (filter === 'demo') query = query.eq('is_demo', true);
  if (filter === 'public' || filter === 'private') query = query.eq('visibility', filter);
  if (cursor) query = query.lt('id', cursor);
  const { data, error } = await query;
  if (error) throw new HttpError(503, 'DATABASE', '프로젝트를 불러오지 못했습니다. DB 적용 상태와 연결을 확인해 주세요.');
  const projects = (data ?? []).slice(0, 50);
  return { projects, next_cursor: data && data.length > 50 ? projects[49].id as string : null };
}
export async function getProject(id: string, sessionClient?: Awaited<ReturnType<typeof createClient>>) {
  if (!uuid(id)) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
  const client = sessionClient ?? await createClient();
  const user = await projectUser(client);
  const { data, error } = await client.from('projects').select(projectFields).eq('id', id).maybeSingle();
  if (error) throw new HttpError(503, 'DATABASE', '프로젝트를 불러오지 못했습니다. 다시 시도해 주세요.');
  if (!data) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
  return { project: data, isOwner: user?.id === data.owner_id };
}
