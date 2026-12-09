import Link from 'next/link';
import type { ReactNode } from 'react';
import { loginHref } from '@/lib/login-return';
import { RetryState } from './retry-state';
import styles from './ui-state.module.css';

const symbols = {
  search: 'M14.5 14.5 20 20M8 8l4 4m0-4-4 4M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z',
  lock: 'M4 10h16v11H4zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2',
  folder: 'M3 5h7l3 3h8v12H3zM12 11v6m-3-3h6',
  log: 'M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h4',
  activity: 'M2 12h5l3-8 4 16 3-8h5',
  community: 'M3 4h18v13H9l-6 4zM7 9h10m-10 4h7',
  expired: 'm12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM12 8v5m0 3h.01',
  error: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v6m0 4h.01',
};
type StateProps = {
  icon: keyof typeof symbols; title: string; description?: string; children?: ReactNode; compact?: boolean;
};

export function EmptyState({ icon, title, description, children, compact }: StateProps) {
  return <div className={styles.panel} data-state={icon} data-compact={compact || undefined}>
    <span className={styles.symbol} aria-hidden="true"><svg viewBox="0 0 24 24"><path d={symbols[icon]} /></svg></span>
    <div className={styles.copy} role={icon === 'error' || icon === 'expired' ? 'alert' : undefined}>
      <strong>{title}</strong>
      {description && <p>{description}</p>}
    </div>
    {children && <div className={styles.actions}>{children}</div>}
  </div>;
}

export function StateLink({ href, children, newTab }: { href: string; children: ReactNode; newTab?: boolean }) {
  return <Link className={styles.action} href={href} prefetch={false}
    target={newTab ? '_blank' : undefined} rel={newTab ? 'noopener' : undefined}>{children}</Link>;
}

export function AuthRequired({ returnTo, description, expired = false, inline = false }: {
  returnTo?: string; description?: string; expired?: boolean; inline?: boolean;
}) {
  const href = loginHref(returnTo);
  if (inline && !expired) return <StateLink href={href}>로그인하여 팔로우</StateLink>;
  return <EmptyState compact icon={expired ? 'expired' : 'lock'} title={expired ? '로그인 세션이 만료되었습니다.' : '로그인이 필요합니다.'}
    description={description ?? (expired ? '새 탭에서 로그인한 뒤 이 탭으로 돌아와 다시 시도해 주세요. 현재 입력은 유지됩니다.' : undefined)}>
    <StateLink href={href} newTab={expired}>{expired ? '새 탭에서 로그인' : '로그인'}</StateLink>
  </EmptyState>;
}

export function ErrorState({ title, compact = true }: { title: string; compact?: boolean }) {
  return <EmptyState icon="error" compact={compact} title={title} description="잠시 후 다시 시도해 주세요."><RetryState /></EmptyState>;
}

export function LoadingSkeleton({ label, variant = 'rows', className, view }: {
  label: string; variant?: 'rows' | 'cards' | 'wide-cards'; className?: string; view?: 'grid' | 'list';
}) {
  return <div className={styles.loading} aria-busy="true" data-loading={variant}>
    <p role="status" className="sr-only">{label}</p>
    <ul className={className ?? styles.rows} data-view={view} aria-hidden="true">
      {Array.from({ length: variant === 'cards' ? 3 : 2 }, (_, index) => <li className={styles.placeholder} key={index}>
        {variant !== 'rows' && <span className={styles.image} />}
        <div className={styles.lines}><i /><i /><i /></div>
      </li>)}
    </ul>
  </div>;
}
