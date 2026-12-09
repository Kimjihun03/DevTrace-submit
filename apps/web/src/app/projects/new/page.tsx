import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient, requireUser } from '@/lib/supabase/server';
import { HttpError } from '@/lib/validation';
import { ProjectForm } from './project-form';
import styles from '../../form-surface.module.css';
import { loginHref } from '@/lib/login-return';
import { ErrorState } from '../../ui-state';
export default async function NewProject() {
  try { await requireUser(await createClient()); }
  catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect(loginHref('/projects/new'));
    return <main className={styles.page}><div className={styles.register}><h1>새 프로젝트 등록</h1>
      <ErrorState title="인증 서비스에 연결하지 못했습니다." />
    </div></main>;
  }
  return <main className={styles.page}><div className={`${styles.register} ${styles.enter}`}>
    <Link className={styles.breadcrumb} href="/projects"><span aria-hidden="true">← </span>내 프로젝트</Link>
    <h1>새 프로젝트 등록</h1><p className={styles.muted}>새로운 게임의 개발 과정을 기록해 보세요.</p>
    <ProjectForm demoEnabled={process.env.DEVTRACE_DEMO_ENABLED === 'true'} />
  </div></main>;
}
