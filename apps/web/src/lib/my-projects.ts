import 'server-only';
import { readProjectPage, type MyProjectFilter } from './projects';
import type { createClient } from './supabase/server';
import { HttpError } from './validation';

export type MyProject = Awaited<ReturnType<typeof readProjectPage>>['projects'][number];
export type ProjectSummary = {
  id: string;
  last_activity_at: string | null;
  devlogs: number;
  followers: number;
  tools: { tool: string; connection: 'active' | 'expired' | 'revoked' | 'unknown'; recent: boolean }[];
};

export async function loadMyProjects(client: Awaited<ReturnType<typeof createClient>>, owner: string, filter: MyProjectFilter, cursor: string | null) {
  const countProjects = (visibility: 'public' | 'private') =>
    client.from('projects').select('id', { count: 'exact', head: true }).eq('owner_id', owner).eq('visibility', visibility);
  const [page, published, unpublished] = await Promise.all([
    readProjectPage(client, owner, cursor, filter), countProjects('public'), countProjects('private'),
  ]);
  if (published.count === null || unpublished.count === null) {
    throw new HttpError(503, 'DATABASE', '프로젝트 수를 불러오지 못했습니다.');
  }
  const summary = page.projects.length
    ? await client.rpc('my_project_summaries', { p_ids: page.projects.map(project => project.id) }) : { data: [], error: null };
  return {
    ...page,
    counts: { all: published.count + unpublished.count, public: published.count, private: unpublished.count },
    summaries: new Map(((summary.data ?? []) as ProjectSummary[]).map(item => [item.id, item])),
    summaryUnavailable: Boolean(summary.error),
  };
}
