'use client';

import { useSearchParams } from 'next/navigation';
import type { KeyboardEvent, ReactNode } from 'react';
import styles from './public-project.module.css';

const tabs = [ ['logs', '개발 일지'], ['activity', '개발 현황'], ['community', '커뮤니티'] ] as const;
type Tab = (typeof tabs)[number][0];

function selectTab(tab: Tab, focus = false) {
  const url = new URL(window.location.href);
  url.searchParams.set('tab', tab);
  url.hash = '';
  if (url.href !== window.location.href) window.history.pushState(null, '', url);
  if (focus) document.getElementById(`public-tab-${tab}`)?.focus();
}

export function PublicActivityLink() {
  return <button type="button" onClick={() => selectTab('activity', true)}>자세히 보기 <span aria-hidden="true">›</span></button>;
}

export function PublicProjectTabs({ panels }: { panels: Record<Tab, ReactNode> }) {
  const params = useSearchParams();
  const selected = tabs.find(([id]) => id === params.get('tab'))?.[0]
    ?? (['post', 'type', 'before'].some(key => params.has(key)) ? 'community' : 'logs');

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let target;
    if (event.key === 'ArrowLeft') target = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'ArrowRight') target = (index + 1) % tabs.length;
    else if (event.key === 'Home') target = 0;
    else if (event.key === 'End') target = tabs.length - 1;
    else return;
    event.preventDefault();
    selectTab(tabs[target][0], true);
  }

  return <>
    <div className={styles.tabs} role="tablist" aria-label="프로젝트 콘텐츠">
      {tabs.map(([id, label], index) => <button key={id} type="button" role="tab" id={`public-tab-${id}`}
        aria-controls={`public-panel-${id}`} aria-selected={selected === id} tabIndex={selected === id ? 0 : -1}
        onClick={() => selectTab(id)} onKeyDown={event => onKeyDown(event, index)}>{label}</button>)}
    </div>
    {tabs.map(([id]) => <section key={id} className={styles.pane} role="tabpanel" id={`public-panel-${id}`}
      aria-labelledby={`public-tab-${id}`} hidden={id !== selected} tabIndex={0}>{panels[id]}</section>)}
  </>;
}
