import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getProject } from '@/lib/projects';
import { HttpError } from '@/lib/validation';
import { getDemoActivityCalendar, getDevelopmentOverview } from '@/lib/development-overview';
import { OwnerDashboard } from './owner-dashboard';
import type { BoardSearch } from './project-board';
import { PublicProject } from './public-project';
import { AuthRequired, ErrorState } from '../../ui-state';
const statusNames: Record<string, string> = { planning: '기획 중', developing: '개발 중', testing: '테스트 중', released: '출시', paused: '중단' };
export default async function Project({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<BoardSearch & { view?: string; section?: string; comment?: string | string[];
    published?: string | string[]; draft?: string | string[]; scheduled?: string | string[] }>;
}) {
  let result;
  try { result = await getProject((await params).id); }
  catch (error) {
    if (error instanceof HttpError && error.status === 404) notFound();
    return <main className="content"><h1>프로젝트</h1>
      {error instanceof HttpError && error.status === 401 ? <AuthRequired returnTo={`/projects/${(await params).id}`}
        description="로그인한 뒤 프로젝트를 다시 열어 주세요." /> : <ErrorState title={error instanceof HttpError && error.code.startsWith('AUTH_')
          ? error.message : '프로젝트를 불러오지 못했습니다.'} />}
      <Link href="/projects">내 프로젝트</Link>
    </main>;
  }
  const { project, isOwner } = result;
  const isPublic = project.visibility === 'public';
  const options = await searchParams;
  const preview = isOwner && options.view === 'public';
  if (preview && !isPublic) notFound();
  const overview = isPublic ? await getDevelopmentOverview(project.id)
    .then(data => ({ data, failed: false }), () => ({ data: null, failed: true }))
    : { data: null, failed: false };
  const demoCalendar = project.is_demo && ((isOwner && !preview) || overview.data)
    ? await getDemoActivityCalendar(project.id).catch(() => null) : null;
  if (isOwner && !preview) return <OwnerDashboard key={project.id} project={project} status={statusNames[project.status]}
    overview={overview.data} overviewFailed={overview.failed} showRecords={options.section === 'records'} demoCalendar={demoCalendar} boardSearch={options} />;

  return <PublicProject project={project} status={statusNames[project.status]} overview={overview.data}
    failed={overview.failed} demoCalendar={demoCalendar} preview={preview} search={options} />;
}
