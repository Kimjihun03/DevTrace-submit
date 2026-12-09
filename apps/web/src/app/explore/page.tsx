import Link from 'next/link';
import { Suspense } from 'react';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';
import { ProjectGalleryCard, type GalleryProject } from '../projects/project-gallery-card';
import { ExploreFilters } from './filters';
import styles from './explore.module.css';
import { EmptyState, ErrorState, LoadingSkeleton, StateLink } from '../ui-state';

type SearchParams = Record<string, string | string[] | undefined>;
type Gallery = { projects: GalleryProject[]; genres: string[]; total: number; cursor_missing?: boolean };
const pageSize = 24;
type Filters = { q: string; genre: string; tool: string; mode: string; sort: string };

export default async function Explore({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const raw = await searchParams;
  const q = typeof raw.q === 'string' ? raw.q.trim().slice(0, 100) : '';
  const genre = typeof raw.genre === 'string' ? raw.genre.trim().slice(0, 80) : '';
  const tool = raw.tool === 'unity' || raw.tool === 'codex' || raw.tool === 'claude_code' ? raw.tool : '';
  const mode = raw.mode === 'demo' || raw.mode === 'real' ? raw.mode : 'all';
  const sort = raw.sort === 'new' || raw.sort === 'name' ? raw.sort : 'activity';
  const cursor = typeof raw.cursor === 'string' && uuid(raw.cursor) ? raw.cursor : null;
  const filters = { q, genre, tool, mode, sort };
  const gallery = loadGallery(filters, cursor);
  return <main className={styles.page}>
    <h1>프로젝트 탐색</h1>
    <p className={styles.intro}>만들어지고 있는 게임을 발견하고, 개발 과정에 함께하세요.</p>
    <ExploreFilters key={JSON.stringify(filters)} filters={filters} gallery={gallery} />
    <Suspense fallback={<LoadingSkeleton label="프로젝트를 불러오는 중…" variant="cards" className={styles.grid} />}>
      <ExploreResults filters={filters} hasCursor={raw.cursor !== undefined} invalidCursor={raw.cursor !== undefined && !cursor} gallery={gallery} />
    </Suspense>
  </main>;
}

async function loadGallery(filters: Filters, cursor: string | null) {
  const { q, genre, tool, mode, sort } = filters;
  const client = await createClient().catch(() => null);
  const result = await client?.rpc('explore_public_gallery', {
    p_query: q, p_genre: genre, p_tool: tool, p_mode: mode, p_sort: sort, p_cursor: cursor,
  });
  return result?.error || !result?.data ? null : result.data as Gallery;
}

async function ExploreResults({ filters, hasCursor, invalidCursor, gallery: loadingGallery }: {
  filters: Filters; hasCursor: boolean; invalidCursor: boolean; gallery: Promise<Gallery | null>;
}) {
  const gallery = await loadingGallery;
  const projects = gallery?.projects.slice(0, pageSize) ?? [];
  const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  const next = !invalidCursor && gallery && gallery.projects.length > pageSize
    ? new URLSearchParams({ ...Object.fromEntries(params), cursor: projects[pageSize - 1].id }) : null;

  return <>
    {!gallery ? <ErrorState title="공개 프로젝트를 불러오지 못했습니다." compact={false} />
      : invalidCursor || gallery.cursor_missing ? <EmptyState icon="search" title="프로젝트 목록이 변경되었습니다."
        description="첫 페이지에서 현재 검색 결과를 다시 확인해 주세요." />
      : projects.length === 0 ? <EmptyState icon="search" title={gallery.total ? '이 페이지에 표시할 프로젝트가 없습니다.' : '검색 결과가 없습니다.'}
        description={gallery.total ? '첫 페이지에서 검색 결과를 다시 확인해 주세요.' : '검색어를 바꾸거나 필터를 초기화해 보세요.'}>
        {!gallery.total && <StateLink href="/explore">필터 초기화</StateLink>}
      </EmptyState> : <ul className={styles.grid} aria-label="프로젝트 목록">
      {projects.map(project => <li key={project.id}><ProjectGalleryCard project={project} /></li>)}
    </ul>}
    {(hasCursor || next) && <nav className={styles.pagination} aria-label="탐색 페이지">
      {hasCursor && <Link href={`/explore?${params}`}>첫 페이지</Link>}
      {next && <Link prefetch={false} href={`/explore?${next}`}>다음 프로젝트</Link>}
    </nav>}
  </>;
}
