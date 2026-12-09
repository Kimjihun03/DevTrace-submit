'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import styles from './owner-dashboard.module.css';

type Connection = {
  id: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
};

export function Connections({ projectId, status }: { projectId: string; status: string }) {
  const router = useRouter();
  const path = `/api/v1/projects/${projectId}/connections`;
  const [connections, setConnections] = useState<(Connection & { status: string })[] | null>(null);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ url: string; id: string } | null>(null);

  const load = useCallback((signal?: AbortSignal) => {
    return fetch(path, { cache: 'no-store', signal }).then(async response => {
      const body = await response.json();
      if (response.ok) setConnections((body.connections as Connection[]).map(connection => ({
        ...connection,
        status: connection.revoked_at ? '폐기됨' : Date.parse(connection.expires_at) <= Date.now() ? '만료됨' : '사용 가능',
      })));
      else setError(body.error?.message ?? '연결 목록을 불러오지 못했습니다.');
    }).catch(() => {
      if (!signal?.aborted) setError('연결 목록을 불러오지 못했습니다.');
    });
  }, [path]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function change(method: 'POST' | 'DELETE', url: string) {
    setBusy(true);
    setError('');
    setToken('');
    try {
      if (method === 'POST' && pending.current?.url !== url) pending.current = { url, id: crypto.randomUUID() };
      const response = await fetch(url, method === 'POST' ? {
        method, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_id: pending.current?.id }),
      } : { method });
      if (response.status < 500) pending.current = null;
      if (response.status !== 204) {
        const body = await response.json();
        if (response.ok) setToken(body.token);
        else setError(body.error?.message ?? '연결을 변경하지 못했습니다.');
      }
      await load();
      if (response.ok) router.refresh();
    } catch {
      setError('응답을 받지 못했습니다. 목록을 확인하거나 같은 작업을 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return <section aria-labelledby="unity-connections">
    <div className={styles.sectionhead}><h2 id="unity-connections">Unity Editor</h2><small>{status}</small></div>
    <p>개발 이벤트 수집 전용입니다.</p>
    <button className={styles.primary} disabled={busy || !connections} onClick={() => void change('POST', path)}>Unity 토큰 발급</button>{' '}
    <button disabled={busy} onClick={() => { setError(''); void load(); }}>목록 새로고침</button>
    {error && <p role="alert">{error}</p>}
    {token && <div className="form-stack">
      <p>이 토큰은 지금 한 번만 볼 수 있습니다. 닫기 전에 복사해 주세요.</p>
      <label>새 Unity 연동 토큰<input readOnly value={token} onFocus={event => event.currentTarget.select()} autoComplete="off" spellCheck={false} /></label>
      <button onClick={() => setToken('')}>토큰 숨기기</button>
    </div>}
    {connections?.length === 0 && <p>발급된 토큰이 없습니다.</p>}
    {connections && <ul className="project-list">{connections.map(connection => <li key={connection.id}>
      <div><strong>{connection.status}</strong><br />
        <small>연결 ID {connection.id}</small><br />
        <small>만료 {new Date(connection.expires_at).toLocaleString('ko-KR')}</small></div>
      {!connection.revoked_at && <div>
        <button disabled={busy} onClick={() => { if (window.confirm('기존 토큰을 폐기하고 새 토큰을 발급할까요?')) void change('POST', `${path}/${connection.id}/rotate`); }}>재발급</button>{' '}
        <button className={styles.danger} disabled={busy} onClick={() => { if (window.confirm('이 토큰을 폐기할까요?')) void change('DELETE', `${path}/${connection.id}`); }}>폐기</button>
      </div>}
    </li>)}</ul>}
  </section>;
}
