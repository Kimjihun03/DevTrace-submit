import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import type { ActivityCalendar, getDevelopmentOverview } from '@/lib/development-overview';
import { listDevlogs, listSelectableEvents, type DevlogState } from '@/lib/devlogs';
import { eventLabels } from '@/lib/events/timeline';
import type { getProject } from '@/lib/projects';
import { createClient } from '@/lib/supabase/server';
import { AiConnections } from './ai-connections';
import { readCommunity } from './community';
import { DevlogComments } from './devlog-comments';
import { CommunityControls } from './community-controls';
import { Connections } from './connections';
import { DemoActivity } from './demo-activity';
import { DevelopmentOverview } from './development-overview';
import { DevlogDraftForm } from './devlog-controls';
import { DevlogEntry } from './devlogs';
import { DashboardJump, OwnerTabs } from './owner-tabs';
import { PlayLink } from './play-link';
import { ProjectCoverSettings } from './project-cover-settings';
import { ProjectBoard, type BoardSearch } from './project-board';
import { PublicationControls } from './publication-controls';
import { Timeline } from './timeline';
import styles from './owner-dashboard.module.css';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../ui-state';

type Overview = Awaited<ReturnType<typeof getDevelopmentOverview>>;
type Project = Awaited<ReturnType<typeof getProject>>['project'];
type DailyActivity = { day: string; total: number };
const tools = [['unity', 'Unity Editor'], ['codex', 'Codex'], ['claude_code', 'Claude Code']] as const;
const statusLabels: Record<string, string> = {
  recently_seen: '최근 7일 내 수신', not_recently_seen: '최근 수신 미관측', expired: '만료', revoked: '폐기', unknown: '상태 미확인',
};
const koreanDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
const eventDate = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' });
const dayMs = 86_400_000;

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return <div className={styles.stat}><dt>{label}</dt><dd>{children}</dd></div>;
}

type LogSearch = Partial<Record<DevlogState, string | string[]>>;

async function ownerSnapshot(id: string, isPublic: boolean, isDemo: boolean, cursors: LogSearch) {
  const client = await createClient();
  const [published, drafts, scheduled, events, activityResult, connectionResult, feedback] = await Promise.all([
    listDevlogs(id, 'published', cursors.published, client).catch(() => null),
    listDevlogs(id, 'draft', cursors.draft, client).catch(() => null),
    listDevlogs(id, 'scheduled', cursors.scheduled, client).catch(() => null),
    listSelectableEvents(id, isDemo).catch(() => null),
    isDemo ? null : client.rpc('development_activity', { p_project_id: id, p_timezone: 'Asia/Seoul' }),
    isDemo ? null : client.from('project_connections').select('tool').eq('project_id', id).is('revoked_at', null),
    isPublic ? readCommunity(id).catch(() => null) : null,
  ]);
  return { published, drafts, scheduled, events, activityResult, connectionResult, feedback, now: Date.now() };
}

export async function OwnerDashboard({ project, status, overview, overviewFailed, showRecords, demoCalendar, boardSearch }: {
  project: Project; status: string; overview: Overview; overviewFailed: boolean; showRecords: boolean; demoCalendar: ActivityCalendar | null;
  boardSearch: BoardSearch & LogSearch & { comment?: string | string[] };
}) {
  const id = project.id as string;
  const isPublic = project.visibility === 'public';
  const isDemo = Boolean(project.is_demo);
  const { published, drafts, scheduled, events, activityResult, connectionResult, feedback, now } = await ownerSnapshot(id, isPublic, isDemo, boardSearch);
  const today = koreanDay.format(now);
  const activity = activityResult && !activityResult.error ? activityResult.data as DailyActivity[] : null;
  const calendar = isDemo ? demoCalendar : overview?.calendar ?? (activity && Array.from({ length: 7 }, (_, index) => {
    const date = koreanDay.format(now - (6 - index) * dayMs);
    return { date, active: activity.some(row => row.day === date && row.total > 0) };
  }));
  const days = isDemo || overview ? 30 : 7;
  function logPage(state: DevlogState, label: string, page: typeof published) {
    const params = new URLSearchParams({ section: 'devlogs' });
    for (const key of ['published', 'draft', 'scheduled'] as const) {
      const value = boardSearch[key];
      if (key !== state && typeof value === 'string') params.set(key, value);
    }
    const first = `/projects/${id}?${params}`;
    if (page?.next_cursor) params.set(state, page.next_cursor);
    return <>
      {!page ? <ErrorState title="개발 일지를 불러오지 못했습니다." />
        : page.devlogs.length ? page.devlogs.map(log => <DevlogEntry key={log.id} log={log} canPublish={Boolean(overview)} isOwner />)
          : <p>표시할 일지가 없습니다.</p>}
      <div className={styles.actions}>
        {boardSearch[state] && <Link href={first}>첫 {label} 페이지</Link>}
        {page?.next_cursor && <Link href={`/projects/${id}?${params}`}>다음 {label}</Link>}
      </div>
    </>;
  }
  const toolStatuses = tools.map(([key, name]) => {
    const reported = overview?.tools.find(tool => tool.tool === key);
    const status = reported ? statusLabels[reported.status] ?? statusLabels.unknown
      : connectionResult?.error ? '상태 미확인'
      : connectionResult?.data?.some(row => row.tool === key) ? '연결 등록됨' : '미연동';
    return { key, name, status, recent: reported?.status === 'recently_seen' };
  });
  const publicHref = isPublic ? `/projects/${id}?view=public` : undefined;

  return <OwnerTabs name={project.name} status={`${isPublic ? '공개' : '비공개'} · ${status}`} isDemo={isDemo} publicHref={publicHref} panels={{
    overview: <>
      {isDemo ? <p className={styles.note}>이 프로젝트의 시뮬레이션 기록은 실제 개발 통계에서 제외됩니다.</p> : null}
      <dl className={styles.stats}>
        <Stat label={`최근 ${days}일 ${isDemo ? '시뮬레이션' : '활동'}`}>{calendar ? `${calendar.filter(day => day.active).length}일` : '—'}</Stat>
        {isDemo ? <Stat label="오늘 시뮬레이션">{demoCalendar ? (demoCalendar.at(-1)?.active ? '관측됨' : '미관측') : '—'}</Stat>
          : <Stat label="오늘 Unity 기록">{activity ? `${activity.find(row => row.day === today)?.total ?? 0}건` : '—'}</Stat>}
        <Stat label={published?.next_cursor || boardSearch.published ? '이 페이지 공개 일지' : '공개 일지'}>
          {published && isPublic ? `${published.devlogs.length}개` : published ? '0개' : '—'}</Stat>
        <Stat label="최근 비공개 피드백">{feedback ? `${feedback.messages.length}건` : '—'}</Stat>
      </dl>
      <section className={styles.section}>
        <h2>{isDemo ? '시뮬레이션 활동 달력' : '개발 활동'}</h2>
        {calendar ? <>
          <small>최근 {days}일간 관측된 {isDemo ? '시뮬레이션 ' : ''}활동 · 한국 시간</small>
          {calendar.length > 0 ? <ol className={styles.calendar} aria-label={`최근 ${days}일 ${isDemo ? '시뮬레이션' : '개발'} 활동`}>
            {calendar.map(day => <li key={day.date} data-active={day.active}>
              <time dateTime={day.date}>{day.date.slice(5)}</time><span className="sr-only"> {day.active ? '활동 관측' : '활동 미관측'}</span>
            </li>)}
          </ol> : <p>표시할 활동 날짜가 없습니다.</p>}
          <div className={styles.legend}><span><i data-active="true" />활동 관측</span><span><i />활동 미관측</span></div>
          {!calendar.some(day => day.active) ? <EmptyState compact icon="activity"
            title={isDemo ? '아직 관측된 시뮬레이션 활동이 없습니다.' : '이 기간에 관측된 개발 활동이 없습니다.'}
            description={isDemo ? '전체 기록 보기에서 시뮬레이션을 실행할 수 있습니다.' : '활동이 관측되지 않은 날에도 개발이 진행됐을 수 있습니다.'}>
            {!isDemo && <DashboardJump tab="tools">도구 연동 확인</DashboardJump>}
          </EmptyState> : !isDemo && <p className={styles.note}>활동이 관측되지 않은 날에도 개발이 진행됐을 수 있습니다.</p>}
        </> : <ErrorState title={isDemo ? '시뮬레이션 활동을 불러오지 못했습니다.' : '개발 활동을 불러오지 못했습니다.'} />}
        {isPublic && <details className={styles.disclosure}><summary>자동 공개 개발 현황 자세히 보기</summary>
          <DevelopmentOverview overview={overview} failed={overviewFailed} isDemo={isDemo} demoCalendar={demoCalendar} />
        </details>}
      </section>
      <section className={styles.section}>
        <h2>{isDemo ? '최근 시뮬레이션 기록' : '최근 개발 기록'}</h2>
        {events?.length ? <ul>{events.slice(0, 3).map(event => <li key={event.id} className={styles.row}>
          <div>{eventLabels[event.kind] ?? event.kind}<small>{isDemo ? '시뮬레이션' : 'Unity'}</small></div>
          <time dateTime={event.occurred_at}>{eventDate.format(new Date(event.occurred_at))}</time>
        </li>)}</ul> : events ? <p>표시할 개발 기록이 없습니다.</p> : <ErrorState title="개발 기록을 불러오지 못했습니다." />}
        <details className={styles.disclosure} open={showRecords || undefined}>
          <summary>전체 기록 보기</summary>
          <div className={styles.panel}>
            {isDemo ? <DemoActivity projectId={id} events={events} /> : <Timeline projectId={id} ownerId={project.owner_id} />}
          </div>
        </details>
      </section>
      <section className={styles.section}>
        <div className={styles.sectionhead}><h2>도구 연동 상태</h2><DashboardJump tab="tools">연동 관리</DashboardJump></div>
        {isDemo ? <p>데모 프로젝트는 실제 개발 도구와 연동하지 않습니다.</p> : <ul>
          {toolStatuses.map(tool => <li key={tool.key} className={styles.row}><span>{tool.name}</span><small className={tool.recent ? styles.status : undefined}>{tool.status}</small></li>)}
        </ul>}
        <div className={styles.actions}><DashboardJump tab="devlogs" primary openDraft>개발 일지 작성</DashboardJump></div>
      </section>
    </>,
    devlogs: <>
      <DevlogDraftForm projectId={id} ownerId={project.owner_id} isDemo={isDemo}
        demoRevision={isDemo ? events?.[0]?.id : undefined} aiActivity={overview?.ai_activity} />
      {!overview && <p className={styles.note}>기본 개발 현황 공개에 동의한 공개 프로젝트에서 일지를 발행할 수 있습니다.</p>}
      {published && drafts && scheduled && !boardSearch.published && !boardSearch.draft && !boardSearch.scheduled
        && !published.devlogs.length && !drafts.devlogs.length && !scheduled.devlogs.length
        ? <EmptyState compact icon="log" title="아직 작성한 개발 일지가 없습니다." description="개발 과정을 첫 일지로 남겨 보세요." /> : <>
        <section className={styles.section}><h2>비공개 초안</h2>
          {logPage('draft', '비공개 초안', drafts)}
        </section>
        <section className={styles.section}><h2>{isPublic ? '공개된 개발 일지' : '공개 설정된 개발 일지'}</h2>
          {logPage('published', '공개 일지', published)}
          {(!scheduled || scheduled.devlogs.length > 0 || boardSearch.scheduled) && <>
            <h3>예약된 개발 일지</h3>{logPage('scheduled', '예약 일지', scheduled)}
          </>}
        </section>
      </>}
    </>,
    community: <>
      <section className={styles.section}><Suspense fallback={<LoadingSkeleton label="게시글을 불러오는 중…" />}>
        <ProjectBoard projectId={id} search={boardSearch} owner />
      </Suspense></section>
      {isPublic ? <>
        <dl className={styles.stats}><Stat label="팔로워">—</Stat><Stat label="최근 비공개 피드백">{feedback ? `${feedback.messages.length}건` : '—'}</Stat></dl>
        <p className={styles.note}>팔로워 총수는 현재 제공되지 않습니다.</p>
        <section className={styles.section}><h2>일지 댓글</h2>
          {published?.devlogs.length ? published.devlogs.map(log => <div className={styles.panel} key={log.id} id={`devlog-${log.id}`}>
            <h3>{log.title}</h3><DevlogComments projectId={id} devlogId={log.id} initiallyOpen={boardSearch.comment === log.id} />
          </div>) : published ? <p>공개된 일지가 없습니다.</p> : <ErrorState title="개발 일지를 불러오지 못했습니다." />}
        </section>
        <section className={styles.section}><h2>비공개 피드백</h2>
          <div className={styles.panel}>{feedback
            ? <CommunityControls projectId={id} state={feedback} /> : <ErrorState title="커뮤니티를 불러오지 못했습니다." />}</div>
        </section>
      </> : <p>공개 프로젝트에서 일지 댓글과 비공개 피드백을 확인할 수 있습니다.</p>}
    </>,
    tools: isDemo ? <p>데모 프로젝트에서는 시뮬레이션만 사용할 수 있습니다.</p> : <>
      <div className={styles.panel}><Connections projectId={id} status={toolStatuses[0].status} /></div>
      <AiConnections projectId={id} tools={toolStatuses.filter(tool => tool.key !== 'unity')} />
    </>,
    settings: <>
      <ProjectCoverSettings id={id} path={project.cover_path} />
      <section className={styles.panel}><h2>프로젝트 정보</h2>
        <dl className={styles.fields}>
          <div><dt>프로젝트 이름</dt><dd>{project.name}</dd></div>
          <div><dt>장르</dt><dd>{project.genre || '미입력'}</dd></div>
          <div><dt>개발 상태</dt><dd>{status}</dd></div>
          <div><dt>소개</dt><dd className="whitespace-pre-wrap">{project.description || '아직 소개가 없습니다.'}</dd></div>
        </dl>
        <PlayLink id={id} value={project.game_url} />
        {project.game_url && <p><a href={project.game_url} rel="noopener noreferrer" target="_blank">외부에서 게임 플레이</a></p>}
      </section>
      <section className={styles.section}><h2>공개 설정</h2>
        <p className={styles.status}>● {isPublic ? '공개 프로젝트' : '비공개 프로젝트'}</p>
        {overview && <p>기본 개발 현황 자동 공개에 동의한 상태입니다.</p>}
        <PublicationControls id={id} isPublic={isPublic} needsConsent={!overview && !overviewFailed} />
        {publicHref && <p><Link href={publicHref}>방문자 화면 미리보기</Link></p>}
      </section>
    </>,
  }} />;
}
