import { listDevlogs, type Devlog } from '@/lib/devlogs';
import Link from 'next/link';
import { AiReview, DevlogPublication } from './devlog-controls';
import { DevlogComments } from './devlog-comments';
import { publicPreviewClient } from './public-preview-client';
import styles from './public-project.module.css';
import { EmptyState, ErrorState } from '../../ui-state';

const publishedDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeZone: 'Asia/Seoul' });

export function DevlogEntry({ log, isOwner, canPublish, children }: {
  log: Devlog; isOwner?: boolean; canPublish?: boolean; children?: React.ReactNode;
}) {
  const isAi = log.author_kind === 'ai_summary';
  return <article className="devlog-entry space-y-2">
    <h3>{log.title}</h3>
    {isAi && <p>{log.visibility === 'public' ? 'AI 초안 기반 · 개발자 검토' : 'AI 생성 초안 · 검토 대기'}</p>}
    {isOwner && <p>{log.visibility === 'public' ? '공개 설정됨' : '비공개 초안'}</p>}
    <p className="whitespace-pre-wrap break-words">{log.body}</p>
    {isOwner && (log.author_kind === 'developer' || log.visibility === 'public') &&
      <DevlogPublication id={log.id} published={log.visibility === 'public'} canPublish={Boolean(canPublish)} />}
    {isOwner && isAi && <AiReview id={log.id} title={log.title} body={log.body} canPublish={Boolean(canPublish)} />}
    {children}
  </article>;
}

export async function Devlogs({ projectId, isPublic, preview, openComment, cursor }: {
  projectId: string; isPublic: boolean; preview: boolean; openComment?: string | string[]; cursor?: string | string[];
}) {
  const page = await listDevlogs(projectId, 'published', cursor, preview ? publicPreviewClient() : undefined).catch(() => null);
  const ordered = page?.devlogs;
  const href = `/projects/${projectId}?${preview ? 'view=public&' : ''}tab=logs`;
  return <section aria-labelledby="devlogs-title">
    <div className={`${styles.row} ${styles.spread}`}><h2 id="devlogs-title">개발 일지</h2>{ordered && <small>{ordered.length}개 일지</small>}</div>
    {!ordered ? <ErrorState title="개발 일지를 불러오지 못했습니다." />
      : ordered.length === 0 && <EmptyState compact icon="log" title="아직 공개된 개발 일지가 없습니다." description="개발자의 새로운 소식을 기다려 주세요." />}
    {ordered?.map(log => <article className={styles.entry} id={`devlog-${log.id}`} key={log.id}>
      <small>{log.published_at && <><time dateTime={log.published_at}>{publishedDate.format(new Date(log.published_at))}</time> · </>}
        {log.author_kind === 'ai_summary' ? 'AI 초안 기반 · 개발자 검토' : '개발자 작성'}</small>
      <h3>{log.title}</h3><p className={styles.description}>{log.body}</p>
      {isPublic && <DevlogComments projectId={projectId} devlogId={log.id} preview={preview} initiallyOpen={openComment === log.id} />}
    </article>)}
    {cursor && <Link href={href}>첫 일지 페이지</Link>}
    {page?.next_cursor && <Link href={`${href}&published=${encodeURIComponent(page.next_cursor)}`}>다음 공개 일지</Link>}
  </section>;
}
