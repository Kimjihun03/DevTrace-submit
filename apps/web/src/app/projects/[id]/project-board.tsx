import Link from 'next/link';
import { boardQuery } from '@/lib/project-board';
import type { BoardQuery, BoardState } from '@/lib/project-board';
import { readProjectBoard } from '@/lib/read-project-board';
import { createClient } from '@/lib/supabase/server';
import { HttpError } from '@/lib/validation';
import { BoardFilters, ProjectBoardControls } from './project-board-controls';
import { publicPreviewClient } from './public-preview-client';
import styles from './project-board.module.css';
import { EmptyState, ErrorState } from '../../ui-state';

export type BoardSearch = { post?: string | string[]; type?: string | string[]; before?: string | string[] };

export async function ProjectBoard({ projectId, search, owner, preview }: {
  projectId: string; search: BoardSearch; owner?: boolean; preview?: boolean;
}) {
  const base = owner ? { section: 'community' } : preview ? { view: 'public', tab: 'community' } : { tab: 'community' };
  let query: BoardQuery | undefined;
  let result: { query: BoardQuery; state: BoardState } | { message?: string };
  try {
    query = boardQuery(search.post, search.type, search.before);
    const state = await readProjectBoard(preview ? publicPreviewClient() : await createClient(), projectId, query);
    result = { query, state };
  } catch (error) {
    result = { message: error instanceof HttpError && error.status < 500 ? error.message : undefined };
  }
  return <section className={owner ? styles.board : `${styles.board} ${styles.publicBoard}`} id="project-board" aria-labelledby="project-board-heading">
    <h2 id="project-board-heading">개발자 게시글</h2>
    {'state' in result ? <ProjectBoardControls key={result.query.post ?? 'list'} projectId={projectId}
      query={result.query} state={result.state} owner={owner} preview={preview} /> : <>
      {!search.post && <BoardFilters projectId={projectId} type={query?.type} owner={owner} preview={preview} />}
      {result.message ? <EmptyState compact icon="error" title={result.message} /> : <ErrorState title="게시글을 불러오지 못했습니다." />}
      {Object.hasOwn(search, 'post') || Object.hasOwn(search, 'type') || Object.hasOwn(search, 'before')
        ? <Link href={{ pathname: `/projects/${projectId}`, query: base, hash: 'project-board' }}>게시글 목록으로</Link> : null}
    </>}
  </section>;
}
