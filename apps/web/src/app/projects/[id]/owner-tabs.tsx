'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import styles from './owner-dashboard.module.css';

const tabs = [
  { id: 'overview', title: '개요', intro: '프로젝트의 최근 개발 현황입니다.', icon: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z' },
  { id: 'devlogs', title: '개발 일지', intro: '비공개 초안과 공개 일지를 관리합니다.', icon: 'M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8 8h8m-8 4h8m-8 4h5' },
  { id: 'community', title: '커뮤니티', intro: '개발자 게시글과 댓글을 관리하고 비공개 피드백을 확인합니다.', icon: 'M20 11a8 8 0 0 1-8 8H4l2-4a8 8 0 1 1 14-4Z' },
  { id: 'tools', title: '도구 연동', intro: '프로젝트별 개발 도구와 연동 토큰을 관리합니다.', icon: 'M8 3v5m8-5v5M6 8h12v4a6 6 0 0 1-12 0zm6 10v4' },
  { id: 'settings', title: '프로젝트 설정', intro: '프로젝트 정보와 공개 범위를 확인합니다.', icon: 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2' },
] as const;

type Tab = (typeof tabs)[number]['id'];
const mobileMenu = '(max-width: 620px)';

function subscribeToMenuWidth(update: () => void) {
  const media = window.matchMedia(mobileMenu);
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

function setTab(tab: Tab) {
  const url = new URL(window.location.href);
  if (tab === 'overview') url.searchParams.delete('section');
  else url.searchParams.set('section', tab);
  if (url.href !== window.location.href) window.history.pushState(null, '', url);
}

export function DashboardJump({ tab, primary, openDraft, children }: { tab: Tab; primary?: boolean; openDraft?: boolean; children: ReactNode }) {
  return <button type="button" className={primary ? styles.primary : undefined} onClick={() => {
    if (openDraft) document.getElementById('owner-draft')?.setAttribute('open', '');
    setTab(tab);
    document.getElementById(`owner-tab-${tab}`)?.focus();
  }}>{children}</button>;
}

export function OwnerTabs({ name, status, isDemo, publicHref, panels }: {
  name: string;
  status: string;
  isDemo: boolean;
  publicHref?: string;
  panels: Record<Tab, ReactNode>;
}) {
  const section = useSearchParams().get('section');
  const active = tabs.find(tab => tab.id === section)?.id ?? 'overview';
  const horizontal = useSyncExternalStore(subscribeToMenuWidth, () => window.matchMedia(mobileMenu).matches, () => false);
  useEffect(() => {
    if (!horizontal) return;
    const tab = document.getElementById(`owner-tab-${active}`);
    const nav = tab?.parentElement;
    if (!tab || !nav) return;
    const item = tab.getBoundingClientRect();
    const menu = nav.getBoundingClientRect();
    if (item.left < menu.left) nav.scrollLeft += item.left - menu.left - 3;
    else if (item.right > menu.right) nav.scrollLeft += item.right - menu.right + 3;
  }, [active, horizontal]);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const previous = horizontal ? 'ArrowLeft' : 'ArrowUp';
    const next = horizontal ? 'ArrowRight' : 'ArrowDown';
    let target;
    if (event.key === previous) target = (index + tabs.length - 1) % tabs.length;
    else if (event.key === next) target = (index + 1) % tabs.length;
    else if (event.key === 'Home') target = 0;
    else if (event.key === 'End') target = tabs.length - 1;
    else return;
    event.preventDefault();
    const tab = tabs[target].id;
    setTab(tab);
    document.getElementById(`owner-tab-${tab}`)?.focus();
  }

  return <div className={styles.shell}>
    <aside className={styles.sidebar}>
      <div className={styles.project}>
        <small>프로젝트 관리</small>
        <h2>{name}</h2>
        <span className={styles.status}>● {status}</span> {isDemo && <span className="demo-badge">DEMO</span>}
      </div>
      <div className={styles.nav} role="tablist" aria-label="프로젝트 관리" aria-orientation={horizontal ? 'horizontal' : 'vertical'}>
        {tabs.map((tab, index) => <button type="button" key={tab.id} id={`owner-tab-${tab.id}`} role="tab"
          aria-selected={tab.id === active} aria-controls={`owner-panel-${tab.id}`} tabIndex={tab.id === active ? 0 : -1}
          onClick={() => setTab(tab.id)} onKeyDown={event => navigate(event, index)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={tab.icon} /></svg>{tab.title}
        </button>)}
      </div>
      {publicHref && <div className={styles.sidefoot}><Link href={publicHref}>공개 페이지 보기 <span aria-hidden="true">↗</span></Link></div>}
    </aside>
    <main className={styles.main}>
      <p className={styles.crumb}><Link href="/projects">내 프로젝트</Link> / {name}</p>
      {tabs.map(tab => <section key={tab.id} id={`owner-panel-${tab.id}`} role="tabpanel" aria-labelledby={`owner-tab-${tab.id}`} hidden={tab.id !== active} tabIndex={0}>
        <h1>{tab.title}</h1><p className={styles.intro}>{tab.intro}</p>
        {panels[tab.id]}
      </section>)}
    </main>
  </div>;
}
