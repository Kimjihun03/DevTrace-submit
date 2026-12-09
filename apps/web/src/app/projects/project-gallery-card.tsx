import Link from 'next/link';
import { projectCoverUrl } from '@/lib/project-cover';
import { ProjectCover } from './project-cover';
import styles from './project-gallery-card.module.css';

export type GalleryProject = {
  id: string; name: string; description: string; genre: string; status: string; is_demo: boolean;
  cover_path: string | null; developer_name: string | null; last_activity_date: string | null;
  followers: number; tools: string[];
};

const statuses: Record<string, string> = {
  planning: '기획 중', developing: '개발 중', testing: '테스트 중', released: '출시', paused: '중단',
};
const toolLabels: Record<string, string> = { unity: 'Unity', codex: 'Codex', claude_code: 'Claude Code' };

export function ProjectGalleryCard({ project, compact = false }: { project: GalleryProject; compact?: boolean }) {
  const heading = `project-${project.id}`;
  const tools = project.tools.map(tool => toolLabels[tool]).filter(Boolean).join(' · ');
  const Title = compact ? 'h3' : 'h2';
  return <Link href={`/projects/${project.id}`} aria-labelledby={heading} className={compact ? `${styles.card} ${styles.compact}` : styles.card}>
    <ProjectCover className={`explore-cover ${styles.cover}`} src={projectCoverUrl(project.id, project.cover_path)} />
    <div className={styles.body}>
      <div className={styles.meta}>
        <span className={styles.genre}>{project.genre || '장르 미입력'}</span>
        <span className={styles.state}>{statuses[project.status]}</span>
        {project.is_demo && <span className={styles.demo}>DEMO</span>}
      </div>
      <Title id={heading} className={styles.title}>{project.name}</Title>
      <p className={styles.owner}>{project.developer_name || '개발자명 미등록'}{!compact && tools && ` · ${tools}`}</p>
      {!compact && <p className={styles.description}>{project.description || '프로젝트 소개가 아직 없습니다.'}</p>}
      <div className={styles.foot}>
        <span>{project.last_activity_date
          ? <><time dateTime={project.last_activity_date}>{project.last_activity_date}</time> {project.is_demo ? '데모 활동' : '활동 관측'}</>
          : project.is_demo ? '데모 활동 미관측' : '활동 미관측'}</span>
        <span>팔로워 {project.followers.toLocaleString('ko-KR')}명</span>
      </div>
    </div>
  </Link>;
}
