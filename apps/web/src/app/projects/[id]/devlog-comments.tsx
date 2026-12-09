'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CommunityControls, type CommunityState } from './community-controls';

export function DevlogComments({ projectId, devlogId, preview, initiallyOpen }: {
  projectId: string; devlogId: string; preview?: boolean; initiallyOpen?: boolean;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const search = useSearchParams();
  const cursor = search.get('published');
  const location = search.get('section') === 'community' ? 'section=community' : 'tab=logs';
  const returnTo = `/projects/${projectId}?${location}&comment=${devlogId}${cursor ? `&published=${encodeURIComponent(cursor)}` : ''}#devlog-${devlogId}`;
  const running = useRef(false);
  const [state, setState] = useState<CommunityState>();
  const [failure, setFailure] = useState('');
  const [pending, setPending] = useState(false);
  const load = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setPending(true);
    setFailure('');
    try {
      const response = await fetch(`/api/v1/projects/${projectId}/community?devlog=${devlogId}${preview ? '&view=public' : ''}`);
      if (response.status === 404) {
        setState(undefined);
        setFailure('공개된 일지 댓글을 찾을 수 없습니다.');
      } else if (!response.ok) throw new Error();
      else setState(await response.json());
    } catch { setFailure('댓글을 불러오지 못했습니다.'); }
    finally { running.current = false; setPending(false); }
  }, [projectId, devlogId, preview]);
  useEffect(() => {
    if (!initiallyOpen || !details.current) return;
    details.current.open = true;
    void load();
  }, [initiallyOpen, load]);

  return <details ref={details} onToggle={event => {
    if (event.currentTarget.open && !state && !failure) void load();
  }}>
    <summary>댓글 보기</summary>
    {pending && <p role="status">댓글을 불러오는 중…</p>}
    {failure && <div><p role="alert">{failure}</p><button type="button" onClick={() => void load()}>댓글 다시 불러오기</button></div>}
    {state && <CommunityControls projectId={projectId} devlogId={devlogId} preview={preview} state={state} onChange={load} commentReturnTo={returnTo} />}
  </details>;
}
