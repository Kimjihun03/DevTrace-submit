export const coverBucket = 'project-covers';

/** @param {import('@supabase/supabase-js').SupabaseClient} client */
export async function cleanupProjectCovers(client) {
  const claimed = await client.rpc('claim_project_cover_cleanup');
  if (claimed.error) throw new Error('Could not claim cover cleanup jobs.');
  const paths = claimed.data;
  if (!paths?.length) return 0;
  const removed = await client.storage.from(coverBucket).remove(paths);
  if (removed.error) throw new Error('Could not remove cover objects.');
  const confirmed = await client.rpc('confirm_project_cover_cleanup', { p_paths: paths });
  if (confirmed.error) throw new Error('Could not confirm cover cleanup jobs.');
  return paths.length;
}
