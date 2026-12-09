'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { AuthRequired } from '../../ui-state';

type Message = { id: string; body: string; created_at: string; canEdit: boolean; canRemove: boolean };
export type CommunityState = { signedIn: boolean; following: boolean; messages: Message[] };
const timestamp = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' });

export function CommunityControls({ projectId, devlogId, state, part, preview, onChange, commentReturnTo }: {
  projectId: string; devlogId?: string; state: CommunityState; part?: 'follow' | 'feedback'; preview?: boolean;
  onChange?: () => Promise<void>;
  commentReturnTo?: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const [expired, setExpired] = useState(false);
  const running = useRef(false);
  const [editing, setEditing] = useState<string>();
  const projectPath = `/projects/${projectId}`;
  const returnTo = commentReturnTo ?? (part === 'follow' ? projectPath : `${projectPath}?tab=community#project-feedback`);
  async function send(action: string, options: { body?: string; message?: string } = {}) {
    if (running.current) return false;
    running.current = true;
    setPending(true);
    setNotice('');
    setFailed(false);
    setExpired(false);
    try {
      const response = await fetch(`/api/v1/projects/${projectId}/community`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, devlog: devlogId, ...options }),
      });
      if (!response.ok) {
        if (response.status === 401) { setExpired(true); return false; }
        setFailed(true);
        setNotice(response.status === 429 ? '요청이 많습니다. 잠시 후 다시 시도해 주세요.' : '저장하지 못했습니다. 권한과 네트워크 상태를 확인해 주세요.');
        return false;
      }
      if (onChange) await onChange();
      else router.refresh();
      setNotice(part === 'follow' ? (action === 'follow' ? '팔로우했습니다.' : '팔로우를 취소했습니다.') : '저장했습니다.');
      return true;
    } catch {
      setFailed(true);
      setNotice('연결이 끊겼습니다. 다시 시도해 주세요.');
      return false;
    } finally { running.current = false; setPending(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>, action: string, message?: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = String(new FormData(form).get('body') ?? '');
    if (await send(action, { body, message })) {
      form.reset();
      setEditing(undefined);
    }
  }
  const follow = <button disabled={pending} type="button" aria-pressed={part === 'follow' ? state.following : undefined}
    onClick={() => send(state.following ? 'unfollow' : 'follow')}>
      {state.following ? '팔로우 취소' : '프로젝트 팔로우'}
    </button>;
  const feedback = expired ? <AuthRequired expired returnTo={returnTo} />
    : failed ? <p role="alert">{notice}</p> : <output role="status">{notice}</output>;
  if (part === 'follow') return preview ? null : <div>{state.signedIn ? follow : <AuthRequired returnTo={returnTo} inline />}
    {feedback}
  </div>;

  const heading = part === 'feedback' ? '비공개 피드백' : devlogId ? '일지 댓글' : '프로젝트 커뮤니티';
  return <section className="community" aria-label={heading} id={part === 'feedback' ? 'project-feedback' : undefined}>
    <h3>{heading}</h3>
    {part === 'feedback' && <small>피드백은 작성자와 프로젝트 소유자만 볼 수 있습니다.</small>}
    {!part && !devlogId && state.signedIn && follow}
    {state.messages.map(message => <article key={message.id} className="community-message">
      <time dateTime={message.created_at}>{timestamp.format(new Date(message.created_at))}</time>
      {editing === message.id ? <form className="form-stack" onSubmit={event => submit(event, 'edit', message.id)}>
        <label>댓글 수정<textarea name="body" defaultValue={message.body} required maxLength={1000} /></label>
        <button disabled={pending}>수정 저장</button>
        <button type="button" onClick={() => setEditing(undefined)}>취소</button>
      </form> : <p className="whitespace-pre-wrap">{message.body}</p>}
      {message.canEdit && editing !== message.id && <button disabled={pending} type="button" onClick={() => setEditing(message.id)}>수정</button>}
      {message.canRemove && <button className="danger-action" disabled={pending} type="button" onClick={() => send('remove', { message: message.id })}>삭제</button>}
    </article>)}
    {state.messages.length === 0 && devlogId && <p>등록된 댓글이 없습니다.</p>}
    {state.signedIn ? <form className="form-stack" onSubmit={event => submit(event, devlogId ? 'comment' : 'feedback')}>
      <label><span className={part === 'feedback' ? 'sr-only' : undefined}>{devlogId ? '댓글 작성' : '비공개 피드백'}</span>
        <textarea name="body" required maxLength={1000} rows={3}
          placeholder={part === 'feedback' ? '개발자에게 전달할 의견을 작성하세요.' : undefined} /></label>
      {!devlogId && !part && <small>피드백은 작성자와 프로젝트 소유자만 볼 수 있습니다.</small>}
      <button disabled={pending}>{devlogId ? '댓글 등록' : '피드백 보내기'}</button>
    </form> : preview ? null : <AuthRequired returnTo={returnTo}
      description={devlogId ? '로그인하면 일지에 댓글을 남길 수 있습니다.' : '로그인하면 개발자에게 비공개 피드백을 보낼 수 있습니다.'} />}
    {feedback}
  </section>;
}
