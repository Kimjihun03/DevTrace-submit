'use client';

import { createBrowserClient } from '@supabase/ssr';
import { useEffect, useRef, useState } from 'react';
import { LoadingSkeleton } from '../../ui-state';
import { compareEvents, eventLabels, mergeEvents, type TimelineEvent } from '@/lib/events/timeline';
import { supabaseConfig } from '@/lib/supabase/config';
import styles from './owner-dashboard.module.css';

const pageSize = 50;
const eventFields = 'id,kind,source,occurred_at,received_at';
const config = supabaseConfig();
type Activity = { day: string; total: number };
type Connection = '연결 중' | '동기화 중' | '실시간 연결됨' | '연결 끊김' | '시뮬레이션';
const tools = { '': '전체 도구', unity: 'Unity', codex: 'Codex', claude_code: 'Claude Code', demo: '시뮬레이션' };
type Tool = keyof typeof tools;
type Filters = { tool: Tool; kind: string; start: string; end: string };
const defaultFilters: Filters = { tool: '', kind: '', start: '', end: '' };
const timezone = 'Asia/Seoul';
const dayMs = 86_400_000;
const selectionLimit = 50;
type FeedProject = { projectId: string; ownerId: string };
type Selection = { ids: string[]; change: (ids: string[]) => void };

export function Timeline({ projectId, ownerId }: FeedProject) {
  const [kind, setKind] = useState('');
  if (!config) return <p role="alert">Supabase 연결 설정을 확인해 주세요.</p>;
  return <section aria-labelledby="timeline-title">
    <div className={styles.sectionhead}><h2 id="timeline-title">개발 타임라인</h2><small>최근 7일 활동</small></div>
    <label className={styles.filter}>이벤트 종류 <select value={kind} onChange={event => setKind(event.target.value)}>
      <option value="">전체</option>
      {Object.entries(eventLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <TimelineFeed key={kind} projectId={projectId} ownerId={ownerId} kind={kind} />
  </section>;
}

export function DraftEventPicker({ projectId, ownerId, aiActivity, isDemo, demoRevision, selection }: FeedProject & {
  aiActivity?: 'not_observed' | { tool: string; observed_count: number }[];
  isDemo: boolean; demoRevision?: string; selection: Selection;
}) {
  const [draft, setDraft] = useState(defaultFilters);
  const [filters, setFilters] = useState(defaultFilters);
  const [filterError, setFilterError] = useState('');
  if (!config) return <p role="alert">Supabase 연결 설정을 확인해 주세요.</p>;
  const aiDraft = draft.tool === 'codex' || draft.tool === 'claude_code';
  const aiSelected = filters.tool === 'codex' || filters.tool === 'claude_code';
  const count = Array.isArray(aiActivity) ? aiActivity.find(item => item.tool === filters.tool)?.observed_count : undefined;
  const { kind, start, end } = filters;

  function apply() {
    if (!aiDraft && draft.start && draft.end && draft.start > draft.end) {
      setFilterError('시작일은 종료일보다 늦을 수 없습니다.');
      return;
    }
    setFilterError('');
    setFilters(aiDraft ? { ...filters, tool: draft.tool } : draft);
  }

  return <fieldset className={styles.timelinePanel}>
    <legend>일지에 포함할 개발 기록</legend>
    <div className={styles.timelineHeader}>
      <div className={styles.sectionhead}>
        <span role="status">{selection.ids.length}개 선택</span>
        {selection.ids.length > 0 && <button type="button" onClick={() => selection.change([])}>선택 모두 해제</button>}
      </div>
      <p className={styles.note}>선택한 기록은 종류별 건수로 일지에 추가됩니다. 발생일은 한국 시간 기준입니다.</p>
      <div className={styles.timelineFilters} role="group" aria-label="개발 기록 필터">
        <div className={styles.timelineField}><label htmlFor="timeline-tool">도구</label><select id="timeline-tool" value={draft.tool} onChange={event => setDraft({ ...draft, tool: event.target.value as Tool })}>
          {Object.entries(tools).filter(([value]) => !value || (isDemo ? value === 'demo' : value !== 'demo'))
            .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></div>
        <div className={styles.timelineField}><label htmlFor="timeline-kind">이벤트 종류</label><select id="timeline-kind" disabled={aiDraft} value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value })}>
          <option value="">전체 종류</option>
          {Object.entries(eventLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></div>
        <div className={styles.timelineField}><label htmlFor="timeline-start">시작일</label><input id="timeline-start" type="date" disabled={aiDraft} value={draft.start} max="9999-12-31" onChange={event => setDraft({ ...draft, start: event.target.value })} /></div>
        <div className={styles.timelineField}><label htmlFor="timeline-end">종료일</label><input id="timeline-end" type="date" disabled={aiDraft} value={draft.end} max="9999-12-31" onChange={event => setDraft({ ...draft, end: event.target.value })} /></div>
        <div className={styles.timelineFilterActions}>
          <button className={styles.primary} type="button" onClick={apply}>필터 적용</button>
          <button type="button" onClick={() => { setDraft(defaultFilters); setFilters(defaultFilters); setFilterError(''); }}>필터 초기화</button>
        </div>
      </div>
      {filterError && <p role="alert">{filterError}</p>}
      {aiDraft && <p className={styles.note}>날짜와 종류는 Unity 개별 기록에만 적용됩니다.</p>}
    </div>
    <div hidden={aiSelected}>
      <TimelineFeed key={`${kind}:${start}:${end}:${demoRevision ?? ''}`} projectId={projectId} ownerId={ownerId}
        kind={kind} start={start} end={end} isDemo={isDemo} selection={selection} />
    </div>
    {aiSelected && <div className={styles.timelineAggregate} aria-live="polite">
      <p>{tools[filters.tool]} 개별 기록은 현재 조회할 수 없습니다.</p>
      <p>{count !== undefined ? `최근 30일 공개 집계 · 응답 종료 ${count}건` : '표시할 최근 30일 공개 집계가 없습니다.'}</p>
    </div>}
  </fieldset>;
}

function TimelineFeed({ projectId, ownerId, kind, start = '', end = '', isDemo = false, selection }: FeedProject & {
  kind: string; start?: string; end?: string; isDemo?: boolean; selection?: Selection;
}) {
  const picker = selection !== undefined;
  const [rows, setRows] = useState<TimelineEvent[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [connection, setConnection] = useState<Connection>('연결 중');
  const [error, setError] = useState('');
  const [statsError, setStatsError] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [unread, setUnread] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const readingOlder = useRef(false);
  const controls = useRef<{ loadMore: () => void; retry: () => void; showLatest: () => void } | null>(null);

  useEffect(() => {
    if (!config) return;
    const client = createBrowserClient(config.url, config.key);
    const startTime = start ? Date.parse(`${start}T00:00:00+09:00`) : 0;
    const endTime = end ? Date.parse(`${end}T00:00:00+09:00`) + dayMs : 0;
    const abort = new AbortController();
    const seen = new Set<string>();
    const deferred: TimelineEvent[] = [];
    let head: TimelineEvent | undefined;
    let cursor: TimelineEvent | undefined;
    let hasMore = false;
    let subscribed = false;
    let revision = 0;
    let pending = Promise.resolve();
    let statsTimer: ReturnType<typeof setTimeout> | undefined;
    let statsRunning = false;
    let statsDirty = false;
    const current = () => !abort.signal.aborted;

    function display(items: TimelineEvent[]) {
      if (!items.length) return;
      for (const row of items) if (!head || compareEvents(row, head) < 0) head = row;
      setRows(previous => mergeEvents(previous, items));
    }

    function accept(items: TimelineEvent[], mode: 'page' | 'sync' | 'live') {
      const viewport = list.current;
      const aboveViewport = viewport?.getClientRects().length ? viewport.scrollTop > 8 : readingOlder.current;
      const visible: TimelineEvent[] = [];
      for (const row of items) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        const newer = mode === 'live' || (mode === 'sync' && head && compareEvents(row, head) < 0);
        if (newer && (aboveViewport || deferred.length)) deferred.push(row);
        else visible.push(row);
      }
      display(visible);
      setUnread(deferred.length);
    }

    async function page(before?: TimelineEvent) {
      const order = isDemo ? 'occurred_at' : 'received_at';
      let query = (isDemo
        ? client.from('demo_events').select('id,kind,source,occurred_at').eq('source', 'simulation')
        : client.from('development_events').select(eventFields).eq('source', 'system_auto'))
        .eq('project_id', projectId).order(order, { ascending: false }).order('id', { ascending: false }).limit(pageSize + 1);
      if (kind) query = query.eq('kind', kind);
      if (start) query = query.gte('occurred_at', new Date(startTime).toISOString());
      if (end) query = query.lt('occurred_at', new Date(endTime).toISOString());
      if (before) query = query.or(`${order}.lt.${before.received_at},and(${order}.eq.${before.received_at},id.lt.${before.id})`);
      const result = await query.abortSignal(abort.signal);
      if (result.error) throw result.error;
      const items = result.data.slice(0, pageSize) as (Omit<TimelineEvent, 'received_at'> & { received_at?: string })[];
      return { items: items.map(row => ({ ...row, received_at: row.received_at ?? row.occurred_at })), more: result.data.length > pageSize };
    }

    function scheduleStats() {
      statsDirty = true;
      if (picker || statsTimer || statsRunning || !current()) return;
      statsTimer = setTimeout(async () => {
        statsTimer = undefined;
        statsDirty = false;
        statsRunning = true;
        try {
          const result = await client.rpc('development_activity', {
            p_project_id: projectId, p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, p_kind: kind || null,
          }).abortSignal(abort.signal);
          if (current()) {
            setStatsError(Boolean(result.error));
            if (!result.error) setActivity(result.data);
          }
        } catch {
          if (current()) setStatsError(true);
        } finally {
          statsRunning = false;
          if (statsDirty) scheduleStats();
        }
      }, 750);
    }

    function enqueue(work: () => Promise<void>) {
      pending = pending.then(async () => {
        if (!current()) return;
        setBusy(true);
        setError('');
        try { await work(); }
        catch { if (current()) setError('개발 기록을 불러오지 못했습니다. 다시 시도해 주세요.'); }
        finally { if (current()) setBusy(false); }
      });
    }

    function sync() {
      const version = revision;
      enqueue(async () => {
        if (revision !== version) return;
        if (subscribed) setConnection('동기화 중');
        const boundary = cursor;
        let before: TimelineEvent | undefined;
        do {
          const result = await page(before);
          if (!current() || revision !== version) return;
          accept(result.items, 'sync');
          before = result.items.at(-1);
          if (!boundary) {
            cursor = before;
            hasMore = result.more;
            setMore(hasMore);
            break;
          }
          if (!result.more || !before || compareEvents(before, boundary) >= 0) break;
        } while (before);
        scheduleStats();
        setConnection(isDemo ? '시뮬레이션' : subscribed ? '실시간 연결됨' : '연결 끊김');
      });
    }

    controls.current = {
      retry: sync,
      showLatest: () => {
        const scroll = list.current;
        if (scroll) { scroll.scrollTop = 0; scroll.focus({ preventScroll: true }); }
        readingOlder.current = false;
        display(deferred.splice(0));
        setUnread(0);
      },
      loadMore: () => enqueue(async () => {
        if (!cursor || !hasMore) return;
        const result = await page(cursor);
        if (!current()) return;
        accept(result.items, 'page');
        cursor = result.items.at(-1) ?? cursor;
        hasMore = result.more;
        setMore(hasMore);
      }),
    };

    const channel = client.channel(`development-events:${projectId}:${crypto.randomUUID()}`);
    let initial: ReturnType<typeof setTimeout> | undefined;
    const dispose = () => {
      if (!current()) return;
      abort.abort();
      clearTimeout(initial);
      clearTimeout(statsTimer);
      controls.current = null;
      void client.removeChannel(channel);
    };
    function loseSession() {
      if (current()) {
        dispose();
        setRows([]);
        setUnread(0);
        setActivity([]);
        setMore(false);
        setBusy(false);
        setConnection('연결 끊김');
        setError('프로젝트 소유자 계정으로 로그인해 주세요.');
      }
    }
    const { data: auth } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || session?.user.id !== ownerId) loseSession();
    });

    function disconnected() {
      if (!current()) return;
      subscribed = false;
      revision++;
      setConnection('연결 끊김');
      if (!cursor) {
        clearTimeout(initial);
        sync();
      }
    }

    channel.on('system', {}, (message: { extension?: string; status?: string }) => {
      if (!current() || message.extension !== 'postgres_changes') return;
      if (message.status !== 'ok') {
        disconnected();
        return;
      }
      clearTimeout(initial);
      subscribed = true;
      revision++;
      sync();
    }).on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'development_events', filter: `project_id=eq.${projectId}`,
    }, payload => {
      const incoming = payload.new as TimelineEvent;
      if (!current() || incoming.source !== 'system_auto' || (kind && incoming.kind !== kind)) return;
      const occurred = Date.parse(incoming.occurred_at);
      if ((!start || occurred >= startTime) && (!end || occurred < endTime)) accept([incoming], 'live');
      scheduleStats();
    });

    async function subscribe() {
      try {
        const { data, error } = await client.auth.getSession();
        if (!current()) return;
        if (error || data.session?.user.id !== ownerId) {
          loseSession();
          return;
        }
        if (isDemo) { sync(); return; }
        // Postgres Changes validates the filter using the role in the initial join token.
        await client.realtime.setAuth(data.session.access_token);
        if (!current()) return;
        initial = setTimeout(() => { if (!subscribed) disconnected(); }, 4000);
        channel.subscribe(status => { if (status !== 'SUBSCRIBED') disconnected(); });
      } catch {
        disconnected();
      }
    }
    void subscribe();

    return () => { auth.subscription.unsubscribe(); dispose(); };
  }, [projectId, ownerId, kind, start, end, isDemo, picker]);

  if (!selection) return <>
    <p role="status" className={connection === '실시간 연결됨' ? styles.status : styles.note}>{connection}</p>
    {error && <p role="alert">{error}</p>}
    {(error || connection === '연결 끊김') && <button type="button" disabled={busy} onClick={() => controls.current?.retry()}>다시 조회</button>}
    <h3>최근 7일 실제 개발 활동</h3>
    {statsError && <p role="alert">일별 활동을 갱신하지 못했습니다.</p>}
    {activity.length > 0 ? <ul>{activity.map(day => <li key={day.day}>{day.day} · {day.total}건</li>)}</ul>
      : !statsError && !busy && <p>최근 7일간 관측된 개발 활동이 없습니다.</p>}
    {busy && rows.length === 0 && <LoadingSkeleton label="기록을 불러오는 중입니다." />}
    {!busy && !error && rows.length === 0 && <p>표시할 개발 기록이 없습니다.</p>}
    <ol className="timeline-entries">{rows.map(row => <li key={row.id}>
      <time dateTime={row.occurred_at}>{new Date(row.occurred_at).toLocaleString('ko-KR')}</time>
      {' · '}{eventLabels[row.kind] ?? row.kind}{' · Unity'}
    </li>)}</ol>
    {more && <button type="button" disabled={busy} onClick={() => controls.current?.loadMore()}>이전 기록 더 보기</button>}
  </>;

  return <>
    <div className={styles.timelineStatus}>
      <span role="status" className={connection === '실시간 연결됨' ? styles.status : undefined}>{connection}</span>
      <span className="sr-only" role="status">{unread > 0 ? `새 기록 ${unread}건이 도착했습니다.` : ''}</span>
      {unread > 0 && <button className={styles.primary} type="button" onClick={() => controls.current?.showLatest()}>새 기록 {unread}건 보기</button>}
    </div>
    <div ref={list} className={styles.timelineScroll} role="region" aria-label="개발 기록 목록" tabIndex={0}
      onScroll={event => { readingOlder.current = event.currentTarget.scrollTop > 8; }}>
      {error && <p role="alert">{error}</p>}
      {(error || connection === '연결 끊김') && <button type="button" disabled={busy} onClick={() => controls.current?.retry()}>다시 조회</button>}
      {busy && rows.length === 0 && <LoadingSkeleton label="기록을 불러오는 중입니다." />}
      {!busy && !error && rows.length === 0 && <p role="status">{kind || start || end ? '조건에 맞는 개발 기록이 없습니다.' : '표시할 개발 기록이 없습니다.'}</p>}
      {rows.length > 0 && <ol className={styles.timelineRows}>{rows.map(row => {
        const checked = selection.ids.includes(row.id);
        return <li key={row.id}><label>
          <input type="checkbox" checked={checked} disabled={!checked && selection.ids.length >= selectionLimit}
            onChange={event => selection.change(event.currentTarget.checked ? [...selection.ids, row.id] : selection.ids.filter(id => id !== row.id))} />
          <span><strong>{eventLabels[row.kind] ?? row.kind}</strong><small>{isDemo ? '시뮬레이션' : 'Unity'}</small></span>
          <time dateTime={row.occurred_at}>{new Date(row.occurred_at).toLocaleString('ko-KR', { timeZone: timezone })}</time>
        </label></li>;
      })}</ol>}
      {more && <button type="button" disabled={busy} onClick={() => controls.current?.loadMore()}>이전 기록 더 보기</button>}
    </div>
  </>;
}
