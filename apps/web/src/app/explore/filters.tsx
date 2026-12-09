'use client';

import { Suspense, use, useRef, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import styles from './explore.module.css';

type GalleryFilters = { genres: string[]; total: number };
const defaultGenres = ['액션', '로그라이크', '어드벤처', 'RPG', '시뮬레이션'];

function GenreButtons({ gallery, selected, apply }: {
  gallery?: Promise<GalleryFilters | null>; selected: string; apply: (genre: string) => void;
}) {
  const extra = gallery ? use(gallery)?.genres ?? [] : [];
  const genres = new Map([...defaultGenres, ...extra, ...(selected ? [selected] : [])].map(value => [value.toLowerCase(), value]));
  return ['', ...genres.values()].map(genre => <button key={genre} type="button"
    aria-pressed={selected.toLowerCase() === genre.toLowerCase()}
    onClick={() => apply(genre)}>{genre || '전체 장르'}</button>);
}

function GalleryCount({ gallery }: { gallery: Promise<GalleryFilters | null> }) {
  const data = use(gallery);
  return data ? `프로젝트 ${data.total.toLocaleString('ko-KR')}개` : '검색 결과';
}

export function ExploreFilters({ filters, gallery }: {
  filters: { q: string; genre: string; tool: string; mode: string; sort: string };
  gallery: Promise<GalleryFilters | null>;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const active = filters.q || filters.genre || filters.tool || filters.mode !== 'all' || filters.sort !== 'activity';

  function apply(genre: string, demoChanged = false) {
    if (!form.current) return;
    const data = new FormData(form.current);
    const q = String(data.get('q') ?? '').trim();
    const mode = data.has('includeDemo') ? filters.mode === 'demo' && !demoChanged ? 'demo' : 'all' : 'real';
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (genre) params.set('genre', genre);
    for (const field of ['sort', 'tool']) {
      const value = String(data.get(field) ?? '');
      if (value && value !== 'activity') params.set(field, value);
    }
    if (mode !== 'all') params.set('mode', mode);
    startTransition(() => router.push(params.size ? `/explore?${params}` : '/explore', { scroll: false }));
  }

  return <form ref={form} onSubmit={event => { event.preventDefault(); apply(filters.genre); }}>
    <div className={styles.search}>
      <input type="search" name="q" aria-label="프로젝트 검색" placeholder="게임 또는 개발자 검색"
        defaultValue={filters.q} maxLength={100} />
      <button type="submit">검색</button>
    </div>
    <div className={styles.genres} role="group" aria-label="장르 필터">
      <Suspense fallback={<GenreButtons selected={filters.genre} apply={apply} />}>
        <GenreButtons gallery={gallery} selected={filters.genre} apply={apply} />
      </Suspense>
    </div>
    <div className={styles.toolbar}>
      <span className={styles.count} role="status">
        {pending ? '프로젝트를 불러오는 중…' : <Suspense fallback="검색 결과"><GalleryCount gallery={gallery} /></Suspense>}
      </span>
      {active && <Link href="/explore">초기화</Link>}
      <label><input type="checkbox" name="includeDemo" defaultChecked={filters.mode !== 'real'}
        onChange={() => apply(filters.genre, true)} /> 데모 포함</label>
      <select aria-label="정렬" name="sort" defaultValue={filters.sort} onChange={() => apply(filters.genre)}>
        <option value="activity">최근 개발 활동순</option>
        <option value="new">최근 등록순</option>
        <option value="name">프로젝트명순</option>
      </select>
      <select aria-label="연동 도구" name="tool" defaultValue={filters.tool} onChange={() => apply(filters.genre)}>
        <option value="">모든 연동 도구</option>
        <option value="unity">Unity</option>
        <option value="codex">Codex</option>
        <option value="claude_code">Claude Code</option>
      </select>
    </div>
  </form>;
}
