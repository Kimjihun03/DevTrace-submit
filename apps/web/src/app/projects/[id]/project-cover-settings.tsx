'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { projectCoverUrl } from '@/lib/project-cover';
import { uploadProjectCover } from '@/lib/upload-project-cover';
import { CoverPicker, type CoverSelection } from '../cover-picker';
import { ProjectCover } from '../project-cover';
import styles from './owner-dashboard.module.css';

export function ProjectCoverSettings({ id, path }: { id: string; path?: string | null }) {
  const router = useRouter();
  const [cover, setCover] = useState(path);
  const [selection, setSelection] = useState<CoverSelection>();
  const [pending, setPending] = useState<'upload' | 'remove'>();
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function change(upload: boolean) {
    if (upload && !selection) return;
    setPending(upload ? 'upload' : 'remove');
    setProgress(0);
    setError('');
    setNotice('');
    try {
      if (upload && selection) {
        setCover(await uploadProjectCover(id, selection.file, setProgress));
        setSelection(undefined);
        setNotice('대표 이미지를 저장했습니다.');
      } else {
        const response = await fetch(`/api/v1/projects/${id}/cover`, { method: 'DELETE' });
        if (!response.ok) {
          const result = await response.json();
          throw new Error(result.error?.message ?? '대표 이미지를 제거하지 못했습니다.');
        }
        setCover(null);
        setNotice('대표 이미지를 제거했습니다.');
      }
      router.refresh();
    } catch (error) { setError(error instanceof Error ? error.message : '이미지 변경에 실패했습니다.'); }
    finally { setPending(undefined); }
  }

  return <section className={styles.panel}>
    <h2>대표 이미지</h2>
    <ProjectCover src={projectCoverUrl(id, cover)} className="cover-preview" alt="등록된 대표 이미지" label="기본 커버" />
    <CoverPicker selection={selection} onSelect={setSelection} disabled={Boolean(pending)} />
    {pending === 'upload' && <progress aria-label="대표 이미지 업로드" max={100} value={progress} />}
    {pending && <p role="status">{pending === 'upload' ? (progress < 100 ? '이미지 업로드 중…' : '이미지 확인 및 저장 중…') : '이미지 제거 중…'}</p>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="actions">
      <button className={styles.primary} type="button" disabled={Boolean(pending) || !selection} onClick={() => change(true)}>
        {cover ? '이미지 교체' : '이미지 등록'}
      </button>
      {cover && <button type="button" disabled={Boolean(pending)} onClick={() => change(false)}>이미지 제거</button>}
    </div>
  </section>;
}
