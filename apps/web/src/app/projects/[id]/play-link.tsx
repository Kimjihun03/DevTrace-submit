'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import styles from './owner-dashboard.module.css';

export function PlayLink({ id, value }: { id: string; value: string | null }) {
  const router = useRouter();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = new FormData(event.currentTarget).get('url');
    setBusy(true); setMessage('');
    try {
      const reply = await fetch(`/api/v1/projects/${id}/play-link`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
      });
      if (!reply.ok) throw new Error((await reply.json()).error?.message);
      setMessage('게임 링크를 저장했습니다.');
      router.refresh();
    } catch (failure) { setMessage(failure instanceof Error ? failure.message : '저장하지 못했습니다.'); }
    finally { setBusy(false); }
  }
  return <form onSubmit={save} className="form-stack">
    <label>외부 게임 플레이 링크<input name="url" type="url" placeholder="https://" defaultValue={value ?? ''} maxLength={2000} /></label>
    <button className={styles.primary} type="submit" disabled={busy}>게임 링크 저장</button>
    {message && <p role="status">{message}</p>}
  </form>;
}
