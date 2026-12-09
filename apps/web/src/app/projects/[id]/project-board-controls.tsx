'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import {
  boardKinds, boardLimits, type BoardComment, type BoardCursor, type BoardDetail, type BoardKind,
  type BoardPost, type BoardQuery, type BoardState,
} from '@/lib/project-board';
import styles from './project-board.module.css';
import ownerStyles from './owner-dashboard.module.css';
import { AuthRequired, EmptyState, StateLink } from '../../ui-state';

const timestamp = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' });
const kinds = Object.entries(boardKinds) as [BoardKind, (typeof boardKinds)[BoardKind]][];
type Draft = Pick<BoardDetail, 'kind' | 'title' | 'body'>;
type Change = { action: string; post?: string; comment?: string; body?: string } & Partial<Draft>;
function focusPreview(heading: HTMLHeadingElement | null) { heading?.focus(); }

function Kind({ kind }: { kind: BoardKind }) {
  const { label, icon } = boardKinds[kind];
  return <span className={styles.kind}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>{label}
  </span>;
}

function boardHref(projectId: string, owner?: boolean, preview?: boolean, options: {
  post?: string; type?: BoardKind; before?: BoardCursor;
} = {}) {
  const params = new URLSearchParams({ [owner ? 'section' : 'tab']: 'community' });
  if (preview) params.set('view', 'public');
  if (options.post) params.set('post', options.post);
  if (options.type) params.set('type', options.type);
  if (options.before) params.set('before', `${options.before.created_at},${options.before.id}`);
  return `/projects/${projectId}?${params}#project-board`;
}

export function BoardFilters({ projectId, type, owner, preview }: {
  projectId: string; type?: BoardKind; owner?: boolean; preview?: boolean;
}) {
  return <nav aria-label="게시글 유형" className={styles.filters}>
    <Link href={boardHref(projectId, owner, preview)} aria-current={!type ? 'page' : undefined}>전체</Link>
    {kinds.map(([kind]) => <Link key={kind} href={boardHref(projectId, owner, preview, { type: kind })}
      aria-current={type === kind ? 'page' : undefined}><Kind kind={kind} /></Link>)}
  </nav>;
}

function Status({ post }: { post: Pick<BoardPost, 'kind' | 'closed'> }) {
  if (post.kind === 'announcement') return null;
  const label = post.kind === 'technical' ? (post.closed ? '해결 완료' : '미해결')
    : post.kind === 'ideas' ? (post.closed ? '모집 종료' : '모집 중')
      : (post.closed ? '의견 요청 종료' : '의견 요청 중');
  return <span className={styles.status}>{label}</span>;
}

function DateLabel({ value }: { value: string }) {
  return <time dateTime={value}>{timestamp.format(new Date(value))}</time>;
}

function PostEditor({ post, isPublic, pending, onSave, onCancel }: {
  post?: BoardDetail; isPublic: boolean; pending: boolean; onSave: (draft: Draft) => Promise<boolean>; onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(post ?? { kind: 'technical', title: '', body: '' });
  const [preview, setPreview] = useState(false);
  const [invalid, setInvalid] = useState(false);
  function showPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const next = { kind: fields.get('kind') as BoardKind, title: String(fields.get('title')).trim(), body: String(fields.get('body')).trim() };
    setInvalid(!next.title || !next.body);
    if (next.title && next.body) {
      setDraft(next);
      setPreview(true);
    }
  }

  return <div className={styles.card}>
    {preview ? <>
      <h3 tabIndex={-1} ref={focusPreview}>게시글 미리보기</h3>
      <div className={styles.meta}><Kind kind={draft.kind} /><Status post={{ kind: draft.kind, closed: Boolean(post?.closed && post.kind === draft.kind) }} /></div>
      <h4>{draft.title}</h4><p className={styles.prose}>{draft.body}</p>
      <p>{isPublic ? '저장하면 프로젝트 방문자에게 공개됩니다.' : '현재 소유자만 열람할 수 있습니다. 프로젝트를 공개하면 이 게시글도 공개됩니다.'}</p>
      <div className="actions">
        <button type="button" className={ownerStyles.primary} disabled={pending} onClick={async () => { if (await onSave(draft)) onCancel(); }}>
          {post ? '변경 저장' : isPublic ? '게시글 공개' : '게시글 저장'}
        </button>
        <button type="button" className={styles.secondary} disabled={pending} onClick={() => setPreview(false)}>작성으로 돌아가기</button>
      </div>
    </> : <form className="form-stack" onSubmit={showPreview}>
      <h3>{post ? '게시글 수정' : '게시글 작성'}</h3>
      <label>게시글 유형<select name="kind" defaultValue={draft.kind}>
        {kinds.map(([kind, { label }]) => <option key={kind} value={kind}>{label}</option>)}
      </select></label>
      <label>게시글 제목<input name="title" required maxLength={boardLimits.title} defaultValue={draft.title} /></label>
      <label>게시글 내용<textarea name="body" required rows={6} maxLength={boardLimits.post} defaultValue={draft.body} /></label>
      {invalid && <p role="alert">게시글 제목과 내용을 입력해 주세요.</p>}
      <div className="actions">
        <button className={ownerStyles.primary}>미리보기</button>
        <button type="button" className={styles.secondary} onClick={onCancel}>취소</button>
      </div>
    </form>}
  </div>;
}

function CommentForm({ comment, label, pending, onSave, onCancel }: {
  comment?: BoardComment; label: string; pending: boolean; onSave: (body: string) => Promise<boolean>; onCancel?: () => void;
}) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = String(new FormData(form).get('body')).trim();
    if (await onSave(body)) {
      form.reset();
      onCancel?.();
    }
  }
  return <form className="form-stack" onSubmit={submit}>
    <label>{comment ? '댓글 수정' : `${label} 작성`}
      <textarea name="body" required maxLength={boardLimits.comment} rows={3} defaultValue={comment?.body} />
    </label>
    <div className="actions">
      <button disabled={pending}>{comment ? '수정 저장' : `${label} 등록`}</button>
      {onCancel && <button type="button" className={styles.secondary} disabled={pending} onClick={onCancel}>취소</button>}
    </div>
  </form>;
}

export function ProjectBoardControls({ projectId, query, state, owner, preview }: {
  projectId: string; query: BoardQuery; state: BoardState; owner?: boolean; preview?: boolean;
}) {
  const router = useRouter();
  const [editingPost, setEditingPost] = useState(false);
  const [editingComment, setEditingComment] = useState<string>();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const [expired, setExpired] = useState(false);
  const running = useRef(false);
  const { post } = state;
  const commentLabel = post?.kind === 'technical' ? '답변' : '댓글';
  const canManage = owner && state.isOwner;

  const href = (options?: Parameters<typeof boardHref>[3]) => boardHref(projectId, owner, preview, options);

  async function send(change: Change) {
    if (running.current) return false;
    running.current = true;
    setNotice('');
    setFailed(false);
    setExpired(false);
    setPending(true);
    try {
      const response = await fetch(`/api/v1/projects/${projectId}/board`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change),
      });
      if (response.status === 401) { setExpired(true); return false; }
      const result = await response.json();
      if (!response.ok) {
        setFailed(true);
        setNotice(result.error?.message ?? '저장하지 못했습니다. 다시 시도해 주세요.');
        return false;
      }
      if (change.action === 'create_post') router.push(href({ post: result.id }));
      else if (change.action === 'remove_post') router.push(href());
      else if (change.action === 'create_comment' && query.before) router.push(href({ post: post?.id }));
      router.refresh();
      setNotice(change.action.startsWith('remove_') ? '삭제했습니다.' : '저장했습니다.');
      return true;
    } catch {
      setFailed(true);
      setNotice('연결을 확인한 후 다시 시도해 주세요.');
      return false;
    } finally { running.current = false; setPending(false); }
  }

  function remove(change: Change, message: string) {
    if (window.confirm(message)) void send(change);
  }

  const pageOptions = { post: post?.id, type: query.type };
  const action = canManage && !editingPost && <button type="button" className={ownerStyles.primary}
    onClick={() => setEditingPost(true)}>새 게시글 작성</button>;
  const error = expired ? <AuthRequired expired returnTo={href({ ...pageOptions, before: query.before })} />
    : failed && <p role="alert" className={styles.notice}>{notice}</p>;
  return <>
    {post ? <>
      <Link href={href()}>게시글 목록으로</Link>
      <article className={styles.card}>
        <div className={styles.meta}><Kind kind={post.kind} /><Status post={post} /><DateLabel value={post.created_at} /></div>
        <h3>{post.title}</h3>
        <p className={styles.prose}>{post.body}</p>
        {canManage && <div className="actions">
          {!editingPost && <button type="button" className={styles.secondary} disabled={pending} onClick={() => setEditingPost(true)}>게시글 수정</button>}
          {post.kind !== 'announcement' && <button type="button" className={styles.secondary} disabled={pending} onClick={() =>
            send({ action: post.closed ? 'open_post' : 'close_post', post: post.id })}>
            {post.closed ? '재개' : post.kind === 'technical' ? '해결 완료로 표시' : post.kind === 'ideas' ? '모집 종료하기' : '의견 요청 종료하기'}
          </button>}
          <button type="button" className="danger-action" disabled={pending} onClick={() =>
            remove({ action: 'remove_post', post: post.id }, '게시글과 댓글을 삭제할까요?')}>게시글 삭제</button>
        </div>}
      </article>
      {editingPost && canManage && <PostEditor post={post} isPublic={state.isPublic} pending={pending}
        onSave={draft => send({ action: 'edit_post', post: post.id, ...draft })} onCancel={() => setEditingPost(false)} />}
      {error}
      <h3>{commentLabel}</h3>
      {state.canComment ? <CommentForm label={commentLabel} pending={pending}
        onSave={body => send({ action: 'create_comment', post: post.id, body })} />
        : !preview && <AuthRequired returnTo={href({ ...pageOptions, before: query.before })} description={`로그인하면 ${commentLabel}을 작성할 수 있습니다.`} />}
      {state.items.length === 0 && <p>등록된 {commentLabel}이 없습니다.</p>}
      {state.items.map(comment => <article key={comment.id} className={styles.comment}>
        <DateLabel value={comment.created_at} />
        {editingComment === comment.id ? <CommentForm comment={comment} label={commentLabel} pending={pending}
          onSave={body => send({ action: 'edit_comment', post: post.id, comment: comment.id, body })} onCancel={() => setEditingComment(undefined)} />
          : <p className={styles.prose}>{comment.body}</p>}
        <div className="actions">
          {comment.canEdit && editingComment !== comment.id && <button type="button" className={styles.secondary}
            disabled={pending} onClick={() => setEditingComment(comment.id)}>댓글 수정</button>}
          {comment.canRemove && <button type="button" className="danger-action" disabled={pending} onClick={() =>
            remove({ action: 'remove_comment', post: post.id, comment: comment.id }, '댓글을 삭제할까요?')}>댓글 삭제</button>}
        </div>
      </article>)}
    </> : <>
      {canManage && editingPost && <PostEditor isPublic={state.isPublic} pending={pending}
        onSave={draft => send({ action: 'create_post', ...draft })} onCancel={() => setEditingPost(false)} />}
      {error}
      {state.items.length > 0 && action}
      <BoardFilters projectId={projectId} type={query.type} owner={owner} preview={preview} />
      {state.items.length ? <ul className={styles.list}>{state.items.map(item => <li key={item.id} className={styles.card}>
        <div className={styles.meta}><Kind kind={item.kind} /><Status post={item} /><DateLabel value={item.created_at} /></div>
        <Link className={styles.title} href={href({ post: item.id })} prefetch={false}>{item.title}</Link>
      </li>)}</ul> : !editingPost && <EmptyState compact icon={query.type || query.before ? 'search' : 'community'}
        title={query.before ? '이 페이지에 표시할 게시글이 없습니다.' : query.type ? '선택한 유형의 게시글이 없습니다.'
          : canManage ? '아직 등록한 게시글이 없습니다.' : '아직 공개된 게시글이 없습니다.'}
        description={!query.type && !query.before && canManage ? '질문이나 아이디어 모집 게시글을 작성해 보세요.' : undefined}>
        {query.type && !query.before ? <StateLink href={href()}>필터 초기화</StateLink> : !query.before && action}
      </EmptyState>}
    </>}
    {(query.before || state.next) && <nav aria-label="페이지 이동" className="actions">
      {query.before && <Link href={href(pageOptions)}>첫 페이지</Link>}
      {state.next && <Link href={href({ ...pageOptions, before: state.next })}>다음 페이지</Link>}
    </nav>}
    {!failed && !expired && <output role="status" className={styles.notice}>{notice}</output>}
  </>;
}
