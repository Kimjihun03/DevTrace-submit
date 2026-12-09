import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { loadMyProjects } from '@/lib/my-projects';
import type { MyProjectFilter } from '@/lib/projects';
import { createClient, requireUser } from '@/lib/supabase/server';
import { HttpError, uuid } from '@/lib/validation';
import { DemoControls } from './demo-controls';
import { LogoutButton } from './logout-button';
import { MyProjectCard } from './my-project-card';
import styles from './my-projects.module.css';
import { EmptyState, ErrorState, LoadingSkeleton, StateLink } from '../ui-state';

const filters = [
  ['all', '전체'], ['public', '공개'], ['private', '비공개'], ['demo', 'DEMO'],
] as const;
const views = [['grid', '카드형'], ['list', '목록형']] as const;
type Options = { filter: MyProjectFilter; view: 'grid' | 'list'; cursor: string | null };

function projectsHref({ filter, view, cursor }: Options) {
  const params = new URLSearchParams();
  if (filter !== 'all') params.set('filter', filter);
  if (view === 'list') params.set('view', view);
  if (cursor) params.set('cursor', cursor);
  return params.size ? `/projects?${params}` : '/projects';
}

export default async function Projects({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const options: Options = {
    filter: raw.filter === 'public' || raw.filter === 'private' || raw.filter === 'demo' ? raw.filter : 'all',
    view: raw.view === 'list' ? 'list' : 'grid',
    cursor: uuid(raw.cursor) ? raw.cursor : null,
  };
  let session;
  let errorTitle = '프로젝트를 불러오지 못했습니다.';
  try {
    const client = await createClient();
    const owner = await requireUser(client);
    session = { client, owner: owner.id };
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect('/auth/login');
    if (error instanceof HttpError && error.code.startsWith('AUTH_')) errorTitle = error.message;
  }
  return <main className={styles.page}>
    <div className={styles.heading}>
      <div><h1>내 프로젝트</h1><p>개발 중인 프로젝트를 관리하세요.</p></div>
      <nav className={styles.headingActions} aria-label="프로젝트 메뉴">
        <Link className={styles.primary} aria-label="프로젝트 등록" href="/projects/new">＋ 새 프로젝트</Link>
        {session && <LogoutButton />}
      </nav>
    </div>
    {session ? <Suspense key={projectsHref(options)} fallback={<>
      <ProjectStats />
      <ProjectFilters options={options} />
      <LoadingSkeleton label="프로젝트를 불러오는 중…" variant="wide-cards" className={styles.projects} view={options.view} />
    </>}>
      <ProjectList session={session} options={options} />
    </Suspense> : <ErrorState title={errorTitle} compact={false} />}
  </main>;
}

function ProjectFilters({ options }: { options: Options }) {
  return <div className={styles.bar}>
    <nav aria-label="공개 상태 필터">
      {filters.map(([filter, label]) => <Link key={filter} className={styles.control}
        aria-current={options.filter === filter ? 'true' : undefined}
        href={projectsHref({ ...options, filter, cursor: null })}>{label}</Link>)}
    </nav>
    <nav aria-label="보기 방식">
      {views.map(([view, label]) => <Link key={view} className={styles.control}
        aria-current={options.view === view ? 'true' : undefined} href={projectsHref({ ...options, view })}>
        <span aria-hidden="true">{view === 'grid' ? '▦' : '☰'}</span> {label}</Link>)}
    </nav>
  </div>;
}

function ProjectStats({ counts }: { counts?: { all: number; public: number; private: number } }) {
  return <section aria-label="프로젝트 현황" aria-hidden={!counts || undefined}>
    <dl className={styles.stats}>
      <div><dt>전체 프로젝트</dt><dd>{counts?.all.toLocaleString('ko-KR') ?? '—'}</dd></div>
      <div><dt>공개 프로젝트</dt><dd>{counts?.public.toLocaleString('ko-KR') ?? '—'}</dd></div>
      <div><dt>비공개 프로젝트</dt><dd>{counts?.private.toLocaleString('ko-KR') ?? '—'}</dd></div>
    </dl>
  </section>;
}

async function ProjectList({ session, options }: {
  session: { client: Awaited<ReturnType<typeof createClient>>; owner: string }; options: Options;
}) {
  let result;
  try { result = await loadMyProjects(session.client, session.owner, options.filter, options.cursor); }
  catch { return <><ProjectFilters options={options} /><ErrorState title="프로젝트를 불러오지 못했습니다." compact={false} /></>; }
  const { counts, projects, next_cursor, summaries, summaryUnavailable } = result;
  return <>
    <ProjectStats counts={counts} />
    <ProjectFilters options={options} />
    {summaryUnavailable && <ErrorState title="활동과 프로젝트 통계를 불러오지 못했습니다." />}
    {projects.length ? <ul className={styles.projects} data-view={options.view} aria-label="프로젝트 목록">
      {projects.map(project => <li key={project.id}><MyProjectCard project={project} summary={summaries.get(project.id)} /></li>)}
    </ul> : <EmptyState icon={counts.all ? 'search' : 'folder'}
      title={counts.all === 0 ? '등록한 프로젝트가 없습니다.' : options.cursor ? '이 페이지에 표시할 프로젝트가 없습니다.' : '조건에 해당하는 프로젝트가 없습니다.'}
      description={counts.all === 0 ? '첫 프로젝트의 개발 과정을 기록해 보세요.' : '다른 필터 또는 첫 페이지에서 확인해 보세요.'}>
      {counts.all === 0 ? <StateLink href="/projects/new">새 프로젝트 등록</StateLink>
        : !options.cursor && options.filter !== 'all' && <StateLink href={projectsHref({ ...options, filter: 'all', cursor: null })}>필터 초기화</StateLink>}
    </EmptyState>}
    {(options.cursor || next_cursor) && <nav className={styles.pagination} aria-label="내 프로젝트 페이지">
      {options.cursor && <Link className={styles.control} href={projectsHref({ ...options, cursor: null })}>첫 페이지</Link>}
      {next_cursor && <Link className={styles.control} href={projectsHref({ ...options, cursor: next_cursor })}>다음 페이지</Link>}
    </nav>}
    {counts.all > 0 && <Link className={styles.newProject} href="/projects/new">＋ 새로운 프로젝트 등록
      <small>새로운 게임의 개발 과정을 기록해 보세요.</small></Link>}
    {process.env.DEVTRACE_DEMO_ENABLED === 'true' && <div className={styles.demoControl}><DemoControls /></div>}
  </>;
}
