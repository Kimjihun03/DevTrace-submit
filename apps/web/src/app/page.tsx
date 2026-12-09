import Link from 'next/link';
import type { CSSProperties } from 'react';
import { boardKinds, type BoardKind } from '@/lib/project-board';
import { createClient, getOptionalUser } from '@/lib/supabase/server';
import { HomeReveals } from './home-reveals';
import { ProjectGalleryCard, type GalleryProject } from './projects/project-gallery-card';
import styles from './home.module.css';
import { EmptyState, ErrorState } from './ui-state';

type HomePost = {
  id: string; project_id: string; project_name: string; is_demo: boolean;
  kind: Exclude<BoardKind, 'announcement'>; title: string; comment_count: number;
};

const exampleRecords = [
  ['</>', '스크립트 변경', 'Unity Editor', '방금 전'],
  ['›_', 'AI 개발 활동', 'Codex', '2분 전'],
  ['▶', 'Play Mode 종료', 'Unity Editor', '5분 전'],
  ['≡', '개발 일지 발행', '개발자 작성', '12분 전'],
];
const steps = [
  ['개발 도구 연동', 'Unity Editor와 AI 개발 도구를 프로젝트에 연결합니다.'],
  ['개발 활동 자동 기록', '소스 코드 원문을 수집하지 않고 개발 활동을 기록합니다.'],
  ['개발 과정 공유', '개발 일지를 작성하고 관측된 활동을 공유합니다.'],
  ['커뮤니티 참여', '플레이어와 의견을 나누며 게임을 발전시킵니다.'],
];
const koreanDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
const delay = (ms: number) => ({ '--delay': `${ms}ms` } as CSSProperties);

async function readHomeFeed() {
  const client = await createClient().catch(() => null);
  if (!client) return { projects: null, posts: null };
  const [gallery, board] = await Promise.all([
    client.rpc('explore_public_gallery', {
      p_query: '', p_genre: '', p_tool: '', p_mode: 'all', p_sort: 'activity', p_cursor: null,
    }),
    client.rpc('home_board_posts'),
  ]);
  const since = koreanDay.format(Date.now() - 29 * 86_400_000);
  const data = gallery.data as { projects: GalleryProject[] } | null;
  return {
    projects: gallery.error ? null : (data?.projects ?? [])
      .filter(project => project.last_activity_date && project.last_activity_date >= since).slice(0, 4),
    posts: board.error ? null : board.data as HomePost[],
  };
}

function Arrow({ up = false }: { up?: boolean }) {
  return <span aria-hidden="true" className={styles.arrow} data-up={up || undefined}>{up ? '↗' : '→'}</span>;
}

export default async function Home() {
  const [user, { projects, posts }] = await Promise.all([getOptionalUser().catch(() => undefined), readHomeFeed()]);
  const developerHref = user ? '/projects' : '/auth/signup';

  return <>
    <a className="skip-link" href="#home-content">본문으로 건너뛰기</a>
    <header className={styles.header}>
      <nav aria-label="주 메뉴" className={styles.wrap}>
        <Link className={styles.brand} href="/">Dev<span>Trace</span></Link>
        <Link href="/explore" aria-label="프로젝트 탐색"><span className={styles.navLongLabel}>프로젝트 </span>탐색</Link>
        <a href="#community">커뮤니티</a>
        {user === undefined ? <span role="status">로그인 상태 확인 지연</span> : <>
          <Link href={user ? '/projects' : '/auth/login'}>{user ? '내 프로젝트' : '로그인'}</Link>
          <Link className={`${styles.button} ${styles.primary}`} href={user ? '/projects/new' : developerHref}>
            {user ? '새 프로젝트' : '시작하기'}</Link>
        </>}
      </nav>
    </header>
    <main className={styles.page} id="home-content" tabIndex={-1}>
      <HomeReveals />
      <section className={styles.hero} aria-labelledby="home-title">
        <div className={`${styles.wrap} ${styles.heroInner}`}>
          <div>
            <p className={styles.eyebrow} data-hero-enter>DEVELOPMENT IN THE OPEN</p>
            <h1 id="home-title">
              <span data-hero-enter style={delay(90)}>게임이 만들어지는 과정,</span>
              {' '}<span data-hero-enter style={delay(180)}>그 자체를 기록하다.</span>
            </h1>
            <p className={styles.lead} data-hero-enter style={delay(270)}>개발자의 활동을 자동으로 기록하고, 플레이어와 개발 과정을 공유하는 게임 개발 커뮤니티.</p>
            <div className={styles.actions} data-hero-enter style={delay(360)}>
              <Link className={`${styles.button} ${styles.primary}`} href="/explore">프로젝트 탐색 <Arrow /></Link>
              {user !== undefined && <Link className={styles.button} href={developerHref}>{user ? '내 프로젝트 관리' : '개발자로 시작하기'}</Link>}
            </div>
            <ul className={styles.tools} aria-label="지원 개발 도구" data-hero-enter style={delay(450)}>
              <li><span aria-hidden="true">◇ </span>Unity Editor</li>
              <li><span aria-hidden="true">⌘ </span>Codex</li>
              <li><span aria-hidden="true">〈/〉 </span>Claude Code</li>
            </ul>
          </div>
          <section className={styles.timeline} aria-labelledby="home-timeline" data-hero-enter style={delay(270)}>
            <div className={styles.between}><h2 id="home-timeline">개발 활동 타임라인</h2><span className={styles.example}>● 예시 기록</span></div>
            <ol>
              {exampleRecords.map(([icon, name, tool, time], index) => <li className={styles.event} key={name} data-hero-enter style={delay(360 + index * 80)}>
                <span className={styles.eventIcon} aria-hidden="true">{icon}</span>
                <div><strong>{name}</strong><span className={styles.small}>{tool}</span></div><span className={styles.eventTime}>{time}</span>
              </li>)}
            </ol>
            <p className={styles.notice}>서비스 작동 방식을 보여주는 예시입니다.</p>
          </section>
        </div>
      </section>
      <section className={styles.content} aria-labelledby="home-games">
        <div className={styles.wrap}>
          <div className={styles.between} data-home-reveal>
            <div><h2 id="home-games">개발 중인 게임</h2><p className={styles.sub}>최근 개발 활동이 관측된 공개 프로젝트를 만나보세요.</p></div>
            <Link className={styles.more} href="/explore">전체 프로젝트 보기 <Arrow up /></Link>
          </div>
          {projects?.length ? <ul className={styles.cards} aria-label="최근 활동 프로젝트">
            {projects.map((project, index) => <li key={project.id} data-home-reveal style={delay(index * 80)}>
              <ProjectGalleryCard project={project} compact />
            </li>)}
          </ul> : <div className={styles.empty}>{projects
            ? <EmptyState compact icon="activity" title="최근 30일간 활동이 관측된 공개 프로젝트가 없습니다." />
            : <ErrorState title="공개 프로젝트를 불러오지 못했습니다." />}</div>}
        </div>
      </section>
      <section className={`${styles.content} ${styles.community}`} id="community" aria-labelledby="home-community">
        <div className={styles.wrap}>
          <div data-home-reveal><h2 id="home-community">개발자와 함께 만들어가는 게임</h2>
            <p className={styles.sub}>개발자의 고민에 답하고 새로운 아이디어를 제안하세요.</p></div>
          {posts?.length ? <ul className={styles.posts} aria-label="최근 공개 게시글">
            {posts.map((post, index) => <li key={post.id} data-home-reveal style={delay(index * 80)}>
              <Link className={styles.post} href={`/projects/${post.project_id}?view=public&post=${post.id}`}>
                <span className={styles.eventIcon} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d={boardKinds[post.kind].icon} /></svg></span>
                <div className={styles.postInfo}>
                  <span className={styles.postKind} data-kind={post.kind}>{boardKinds[post.kind].label}</span>
                  <h3>{post.title}</h3><p className={styles.small}>{post.project_name}{post.is_demo && <span className={styles.demo}>DEMO</span>}</p>
                </div>
                <span className={styles.count}>댓글 {post.comment_count.toLocaleString('ko-KR')} <Arrow up /></span>
              </Link>
            </li>)}
          </ul> : <div className={styles.empty}>{posts
            ? <EmptyState compact icon="community" title="아직 공개된 기술 질문, 아이디어 모집, 의견 요청 게시글이 없습니다." />
            : <ErrorState title="커뮤니티 게시글을 불러오지 못했습니다." />}</div>}
        </div>
      </section>
      <section className={`${styles.content} ${styles.how}`} aria-labelledby="home-how">
        <div className={styles.wrap}>
          <div data-home-reveal><h2 id="home-how">DevTrace는 어떻게 작동하나요?</h2>
            <p className={styles.sub}>도구를 연결하고, 개발 과정을 나누세요.</p></div>
          <ol className={styles.steps} aria-label="이용 단계">
            {steps.map(([title, description], index) => <li key={title} data-home-reveal style={delay(index * 80)}>
              <span className={styles.stepIcon} aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <h3>{title}</h3><p>{description}</p>
            </li>)}
          </ol>
        </div>
      </section>
      <section className={styles.content} aria-labelledby="home-principle">
        <div className={`${styles.wrap} ${styles.principle}`} data-home-reveal>
          <div><h2 id="home-principle">기록은 자동으로, 판단은 당신에게.</h2>
            <p>DevTrace는 AI 사용 여부를 판별하거나 게임 품질을 인증하지 않습니다. 관측된 개발 활동을 공유하고, 판단은 플레이어에게 맡깁니다.</p></div>
          {user !== undefined && <Link className={`${styles.button} ${styles.primary}`} href={user ? '/projects/new' : developerHref}>
            {user ? '새 프로젝트 등록' : 'DevTrace 시작하기'} <Arrow up /></Link>}
        </div>
      </section>
    </main>
  </>;
}
