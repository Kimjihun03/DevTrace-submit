'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import styles from './ui-state.module.css';

export function RetryState() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <button type="button" className={styles.action} disabled={pending}
    onClick={() => startTransition(() => router.refresh())}>{pending ? '다시 불러오는 중…' : '다시 시도'}</button>;
}
