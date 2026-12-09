import Link from 'next/link';
import { projectCoverUrl } from '@/lib/project-cover';
import type { MyProject, ProjectSummary } from '@/lib/my-projects';
import { ProjectCover } from './project-cover';
import styles from './my-projects.module.css';

const tools = [['unity', 'Unity'], ['codex', 'Codex'], ['claude_code', 'Claude Code']] as const;
const statuses = { active: '연동됨', expired: '만료됨', revoked: '폐기됨', unknown: '상태 미확인' };
const projectStatuses: Record<string, string> = { planning: '기획 중', developing: '개발 중', testing: '테스트 중', released: '출시', paused: '중단' };
const activityDate = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });

export function MyProjectCard({ project, summary }: { project: MyProject; summary?: ProjectSummary }) {
  const href = `/projects/${project.id}`;
  const isPublic = project.visibility === 'public';
  const lastActivity = summary?.last_activity_at;
  return <article className={styles.project}>
    <ProjectCover className={`project-list-cover ${styles.cover}`} src={projectCoverUrl(project.id, project.cover_path)} />
    <div className={styles.body}>
      <div className={styles.meta}>
        <span><span aria-hidden="true">{isPublic ? '◎ ' : '▣ '}</span>{isPublic ? '공개' : '비공개'}</span>
        <div>
          <span className={styles.tag}>{projectStatuses[project.status]}</span>
          {project.is_demo && <span className={styles.tag}>DEMO</span>}
        </div>
      </div>
      <h2><Link href={href}>{project.name}</Link></h2>
      <p className={styles.genre}>{project.genre || '장르 미입력'}</p>
      <div className={styles.details}>
        <p>{project.is_demo ? '마지막 시뮬레이션' : '마지막 활동 관측'} · {lastActivity
          ? <time dateTime={lastActivity}>{activityDate.format(new Date(lastActivity))}</time>
          : summary ? '미관측' : '확인할 수 없음'}</p>
        {project.is_demo ? <p><span className={styles.tag}>시뮬레이션 모드</span></p>
          : <ul className={styles.tools} aria-label="도구 연동 및 최근 수신">
            {tools.map(([key, name]) => {
              const state = summary?.tools.find(item => item.tool === key);
              return <li className={styles.tag} key={key}>{name} · {state
                ? <>{statuses[state.connection]} · {state.recent ? '최근 7일 내 수신' : '최근 수신 미관측'}</>
                : summary ? '미연동' : '상태 미확인'}</li>;
            })}
          </ul>}
        <div className={styles.metrics}>
          <span>개발 일지 {summary ? `${summary.devlogs.toLocaleString('ko-KR')}개` : '—'}</span>
          <span>팔로워 {summary ? `${summary.followers.toLocaleString('ko-KR')}명` : '—'}</span>
        </div>
      </div>
      <div className={styles.actions}>
        <Link className={styles.manage} href={href}>프로젝트 관리 <span aria-hidden="true">→</span></Link>
        {isPublic && <Link className={styles.secondary} href={`${href}?view=public`}>공개 페이지 보기 <span aria-hidden="true">↗</span></Link>}
      </div>
    </div>
  </article>;
}
