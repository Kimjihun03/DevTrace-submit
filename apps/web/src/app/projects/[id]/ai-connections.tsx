import { createClient } from '@/lib/supabase/server';
import { AiConnectionControls } from './ai-connection-controls';
import styles from './owner-dashboard.module.css';

export async function AiConnections({ projectId, tools }: {
  projectId: string; tools: { key: string; name: string; status: string; recent: boolean }[];
}) {
  const { data, error } = await (await createClient()).from('project_connections').select('id,tool,revoked_at')
    .eq('project_id', projectId).in('tool', ['codex', 'claude_code']).order('revoked_at', { ascending: false, nullsFirst: true }).order('created_at', { ascending: false }).limit(25);
  return <>{tools.map(tool => <section className={styles.panel} key={tool.key}>
    <div className={styles.sectionhead}><h2>{tool.name}</h2><small className={tool.recent ? styles.status : undefined}>{tool.status}</small></div>
    <p className={styles.note}>도구의 응답 종료 활동만 관측합니다. 클라이언트 설정에 따라 기록이 누락되거나 변경될 수 있습니다.</p>
    {error ? <p role="alert">AI 연결을 불러오지 못했습니다.</p> :
      <AiConnectionControls id={projectId} tool={tool} connections={data.filter(row => row.tool === tool.key)} />}
  </section>)}</>;
}
