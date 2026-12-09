'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { overviewConsentVersion, overviewDisclosure } from '@/lib/publication';
import styles from './owner-dashboard.module.css';

export function PublicationControls({ id, isPublic, needsConsent }: { id: string; isPublic: boolean; needsConsent: boolean }) {
  const router = useRouter();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function change(visibility: 'public' | 'private') {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`/api/v1/projects/${id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility, ...(visibility === 'public' && consent ? { overview_consent_version: overviewConsentVersion } : {}) }),
      });
      if (!response.ok) {
        setMessage((await response.json()).error?.message ?? '공개 설정을 변경하지 못했습니다.');
        return;
      }
      setConsent(false);
      router.refresh();
    } catch {
      setMessage('공개 설정을 변경하지 못했습니다. 연결을 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  return <section aria-label="프로젝트 공개 설정">
    {needsConsent && <>
      <p>{overviewDisclosure}</p>
      <label><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> 기본 개발 현황 자동 공개에 동의합니다.</label>
      <button className={styles.primary} type="button" disabled={busy || !consent} onClick={() => void change('public')}>{isPublic ? '기본 개발 현황 공개' : '프로젝트 공개'}</button>
    </>}
    {isPublic && <button className={styles.danger} type="button" disabled={busy} onClick={() => void change('private')}>프로젝트 비공개로 전환</button>}
    {message && <p role="alert">{message}</p>}
  </section>;
}
