'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
export function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function logout() {
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!response.ok) throw new Error();
      router.replace('/auth/login'); router.refresh();
    } catch { setMessage('로그아웃하지 못했습니다. 연결을 확인한 후 다시 시도해 주세요.'); setBusy(false); }
  }
  return <div><button onClick={logout} disabled={busy}>{busy ? '처리 중…' : '로그아웃'}</button>{message && <p role="alert">{message}</p>}</div>;
}
