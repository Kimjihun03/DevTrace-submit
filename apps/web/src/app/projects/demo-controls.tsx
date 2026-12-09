'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { eventLabels } from '@/lib/events/timeline';

export function DemoControls({ projectId }: { projectId?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<{ kind?: string; id: string } | null>(null);
  async function run(kind?: string) {
    const id = pending && pending.kind === kind ? pending.id : crypto.randomUUID();
    setPending({ kind, id });
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/v1/demo', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(projectId ? { project_id: projectId, kind, event_id: id } : { request_id: id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message);
      setPending(null);
      if (!projectId) router.push(`/projects/${data.project.id}`);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : '데모 요청을 완료하지 못했습니다.');
    } finally { setBusy(false); }
  }
  return <div>
    {projectId ? ['script.changed', 'play.entered', 'play.exited'].map(kind =>
      <button key={kind} type="button" disabled={busy} onClick={() => void run(kind)}>{eventLabels[kind]} 시뮬레이션</button>
    ) : <button type="button" disabled={busy} onClick={() => void run()}>데모 프로젝트 만들기</button>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
