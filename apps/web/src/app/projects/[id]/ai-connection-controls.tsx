'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import styles from './owner-dashboard.module.css';

export function AiConnectionControls({ id, tool, connections }: {
  id: string; tool: { key: string; name: string }; connections: { id: string; tool: string; revoked_at: string | null }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  async function change(payload: { tool: string } | { id: string }) {
    setBusy(true); setToken(''); setError('');
    try {
      const reply = await fetch(`/api/v1/projects/${id}/ai-connections`, {
        method: 'id' in payload ? 'DELETE' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const result = await reply.json();
      if (!reply.ok) throw new Error(result.error?.message);
      setToken(result.token ?? '');
      router.refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : '연결을 변경하지 못했습니다.'); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className={styles.primary} disabled={busy} onClick={() => void change({ tool: tool.key })}>{tool.name} 토큰 발급</button>
    {token && <label>한 번만 표시되는 AI 연결 토큰<input readOnly value={token} /></label>}
    {error && <p role="alert">{error}</p>}
    <ul>{connections.map(row => <li key={row.id}>
      {row.tool === 'codex' ? 'Codex' : 'Claude Code'} · {row.id}
      {row.revoked_at ? ' · 폐기됨' : <button type="button" className={styles.danger} disabled={busy} onClick={() => void change({ id: row.id })}>AI 토큰 폐기</button>}
    </li>)}</ul>
  </>;
}
