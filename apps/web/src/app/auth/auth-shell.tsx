import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from '../form-surface.module.css';

export function AuthShell({ signup = false, children }: { signup?: boolean; children: ReactNode }) {
  return <main className={styles.page}>
    <div className={`${styles.auth} ${styles.enter}`}>
      <div className={styles.intro}>
        <span className={styles.symbol} aria-hidden="true">⌁</span>
        <h1>{signup ? '개발의 시작을 함께하세요.' : '다시 만나서 반가워요.'}</h1>
        <p>{signup ? '게임을 만들고, 기록하고, 함께 성장하세요.' : 'DevTrace에서 개발 과정을 이어가세요.'}</p>
      </div>
      {children}
      <p className={styles.back}><Link href="/"><span aria-hidden="true">← </span>메인 페이지로 돌아가기</Link></p>
    </div>
  </main>;
}
