import Link from 'next/link';
import { Suspense } from 'react';
import type { ActivityCalendar, getDevelopmentOverview } from '@/lib/development-overview';
import type { getProject } from '@/lib/projects';
import { projectCoverUrl } from '@/lib/project-cover';
import { ProjectCover } from '../project-cover';
import { readCommunity } from './community';
import { CommunityControls } from './community-controls';
import { DevelopmentDetails, toolNames } from './development-overview';
import { Devlogs } from './devlogs';
import { ProjectBoard, type BoardSearch } from './project-board';
import { PublicActivityLink, PublicProjectTabs } from './public-project-tabs';
import { publicPreviewClient } from './public-preview-client';
import styles from './public-project.module.css';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../ui-state';

type Overview = Awaited<ReturnType<typeof getDevelopmentOverview>>;
type Project = Awaited<ReturnType<typeof getProject>>['project'];

function ActivitySummary({ overview, failed, demo, demoCalendar }: {
  overview: Overview; failed: boolean; demo: boolean; demoCalendar: ActivityCalendar | null;
}) {
  const calendar = overview ? (demo ? demoCalendar : overview.calendar) : null;
  const last = demo ? calendar?.findLast(day => day.active)?.date : overview?.last_activity_date;
  const days = demo ? calendar?.filter(day => day.active).length : overview?.activity_days;
  const observed = demo ? '시뮬레이션 관측' : '활동 관측';
  const unobserved = demo ? '시뮬레이션 미관측' : '활동 미관측';
  return <section className={styles.summary} aria-labelledby="public-overview-title">
    <div className={`${styles.row} ${styles.spread}`}>
      <h2 id="public-overview-title">{demo ? '시뮬레이션 활동 현황' : '자동 공개 개발 현황'}</h2>
      {calendar && <span className={styles.accent}>{days ? observed : unobserved}</span>}
    </div>
    {failed ? <ErrorState title="기본 개발 현황을 불러오지 못했습니다." />
      : !overview ? <p>기본 개발 현황 공개 동의 대기 중입니다.</p>
      : !calendar ? <ErrorState title="시뮬레이션 활동을 불러오지 못했습니다." /> : <>
        <dl className={styles.metrics}>
          <div><dt>{demo ? '최근 30일 시뮬레이션' : '최근 30일 활동'}</dt><dd>{days}일</dd></div>
          <div><dt>마지막 관측</dt><dd>{last && last === calendar.at(-1)?.date ? '오늘'
            : last ? <time className={styles.dateValue} dateTime={last}>{last}</time> : '미관측'}</dd></div>
          {!demo && <div><dt>연동 도구</dt><dd>{overview.tools.length}개</dd></div>}
        </dl>
        <ol className={styles.calendar} aria-label={`최근 30일 ${demo ? '시뮬레이션' : '개발'} 활동 달력, 한국 시간`}>
          {calendar.map(day => <li key={day.date} data-active={day.active} title={`${day.date} · ${day.active ? observed : unobserved}`}>
            <time className="sr-only" dateTime={day.date}>{day.date} · {day.active ? observed : unobserved}</time>
          </li>)}
        </ol>
        <div className={`${styles.row} ${styles.spread} ${styles.legend}`}><span>최근 30일 · 한국 시간</span><span>오늘</span></div>
        <div className={`${styles.row} ${styles.spread}`}>
          <p className={styles.legend}><span><i data-active="true" />{observed}</span><span><i />{unobserved}</span></p>
          <PublicActivityLink />
        </div>
        {!days && <EmptyState compact icon="activity"
          title={demo ? '최근 30일간 관측된 시뮬레이션 활동이 없습니다.' : '최근 30일간 관측된 개발 활동이 없습니다.'} />}
        <small>{demo ? '시뮬레이션 활동은 실제 개발 통계에서 제외됩니다.' : '자동 수집된 활동이며 개발 성과, 게임 품질 또는 기록의 진위를 보증하지 않습니다. 활동이 관측되지 않은 날에도 개발이 진행됐을 수 있습니다.'}</small>
      </>}
  </section>;
}

export async function PublicProject({ project, status, overview, failed, demoCalendar, preview, search }: {
  project: Project; status: string; overview: Overview; failed: boolean;
  demoCalendar: ActivityCalendar | null; preview: boolean; search: BoardSearch & { comment?: string | string[]; published?: string | string[] };
}) {
  const id = project.id as string;
  const demo = Boolean(project.is_demo);
  const state = await readCommunity(id, undefined, preview ? publicPreviewClient() : undefined).catch(() => null);
  return <main className={styles.project}>
    <Link className={styles.back} href={preview ? `/projects/${id}` : '/explore'}>
      <span aria-hidden="true">‹</span> {preview ? '프로젝트 관리' : '프로젝트 탐색'}
    </Link>
    <ProjectCover className={styles.cover} src={projectCoverUrl(id, project.cover_path)} label="기본 커버" />
    <header className={styles.intro}>
      <div className={`${styles.row} ${styles.spread}`}>
        <h1>{project.name}</h1>
        <div className={styles.row}>{demo && <strong className="demo-badge">DEMO</strong>}<span className={styles.accent}>● {status}</span></div>
      </div>
      {(project.genre || overview?.tools.length) ? <div className={`${styles.row} ${styles.tags}`}>
        {project.genre && <span>{project.genre}</span>}
        {overview?.tools.map(({ tool }) => <span key={tool}>{toolNames[tool] ?? tool}</span>)}
      </div> : null}
      <p className={styles.description}>{project.description || '아직 소개가 없습니다.'}</p>
      <div className={styles.row}>
        {project.game_url && <a href={project.game_url} className={styles.play} rel="noopener noreferrer" target="_blank">
          외부에서 게임 플레이 <span aria-hidden="true">↗</span>
        </a>}
        {state && <CommunityControls projectId={id} state={{ ...state, messages: [] }} part="follow" preview={preview} />}
      </div>
    </header>
    <ActivitySummary overview={overview} failed={failed} demo={demo} demoCalendar={demoCalendar} />
    <PublicProjectTabs panels={{
      logs: <Suspense fallback={<LoadingSkeleton label="개발 일지를 불러오는 중…" />}><Devlogs projectId={id} isPublic preview={preview} openComment={search.comment} cursor={search.published} /></Suspense>,
      activity: <div className={styles.activity}>
        {failed ? <ErrorState title="기본 개발 현황을 불러오지 못했습니다." /> : !overview ? <p>기본 개발 현황 공개 동의 대기 중입니다.</p>
          : demo ? <><h2>시뮬레이션 활동</h2><p>상단 달력은 데모에서 관측된 시뮬레이션 활동을 표시합니다.</p></>
            : <DevelopmentDetails overview={overview} publicView />}
      </div>,
      community: <>
        <Suspense fallback={<LoadingSkeleton label="게시글을 불러오는 중…" />}><ProjectBoard projectId={id} search={search} preview={preview} /></Suspense>
        <div className={styles.feedback}>{state ? <CommunityControls projectId={id} state={state} part="feedback" preview={preview} />
          : <ErrorState title="커뮤니티를 불러오지 못했습니다." />}</div>
      </>,
    }} />
  </main>;
}
