import { createClient } from '@/lib/supabase/server';
import type { CommunityState } from './community-controls';

export async function readCommunity(projectId: string, devlogId?: string, client?: Awaited<ReturnType<typeof createClient>>): Promise<CommunityState | null> {
  const db = client ?? await createClient();
  const { data, error } = await db.rpc('read_community', { p_project: projectId, p_devlog: devlogId ?? null });
  if (error) throw error;
  return data;
}
