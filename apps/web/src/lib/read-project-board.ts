import 'server-only';
import type { createClient } from './supabase/server';
import type { BoardQuery, BoardState } from './project-board';
import { HttpError } from './validation';

export async function readProjectBoard(client: Awaited<ReturnType<typeof createClient>>, projectId: string, query: BoardQuery) {
  const { data, error } = await client.rpc('read_project_board', {
    p_project: projectId, p_post: query.post ?? null, p_kind: query.type ?? null,
    p_before: query.before?.created_at ?? null, p_before_id: query.before?.id ?? null,
  });
  if (error?.code === '22023' || error?.code === '22007' || error?.code === '22008') {
    throw new HttpError(400, 'INPUT', '게시글 조회 조건을 확인해 주세요.');
  }
  if (error) throw new HttpError(503, 'DATABASE', '게시글을 불러오지 못했습니다.');
  if (!data) throw new HttpError(404, 'NOT_FOUND', '게시글 또는 프로젝트를 찾을 수 없습니다.');
  return data as BoardState;
}
