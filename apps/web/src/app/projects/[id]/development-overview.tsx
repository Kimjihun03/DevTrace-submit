import type { ActivityCalendar, DevelopmentPatterns, getDevelopmentOverview } from '@/lib/development-overview';

export const toolNames: Record<string, string> = { unity: 'Unity', codex: 'Codex', claude_code: 'Claude Code' };
const connectionLabels: Record<string, string> = {
  recently_seen: '최근 7일 내 수신', not_recently_seen: '유효한 연결 · 최근 수신 미관측',
  expired: '만료', revoked: '폐기', unknown: '상태 미확인',
};
const patternLabels = [
  ['rapid_edits', '동일 스크립트 단시간 반복 수정'],
  ['edit_concentration', '특정 스크립트 수정 집중'],
  ['rapid_play', '단시간 Play Mode 반복 진입'],
  ['content_revisits', '동일 스크립트 내용 재관측'],
] as const;
const patternStates = {
  observed: '관측됨', not_observed: '기준 미충족', insufficient_data: '분석 불충분',
};
const dateFormatter = new Intl.DateTimeFormat('ko-KR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Seoul',
});

function PatternResults({ patterns }: { patterns: DevelopmentPatterns }) {
  return <>
    <p>분석 기간 · {dateFormatter.formatRange(new Date(patterns.starts_at), new Date(patterns.ends_at))} (한국 시간)</p>
    <p>기준 버전 {patterns.version} · 식별 가능 변경 {patterns.identifiable_changes}/{patterns.total_changes}건
      {patterns.identifiable_percent === null ? ' · 비율 산정 불가' : ` · ${patterns.identifiable_percent}%`}
    </p>
    <p>지연 수신 {patterns.delayed_events}건 · 시각 차이로 제외 {patterns.clock_excluded_events}건</p>
    <ul className="pattern-results">{patternLabels.map(([key, label]) => <li key={key}><span>{label}</span>{' '}<strong>{patternStates[patterns.rules[key]]}</strong></li>)}</ul>
  </>;
}

function DemoCalendar({ days }: { days: ActivityCalendar | null }) {
  if (!days) return <p role="alert">시뮬레이션 활동을 불러오지 못했습니다.</p>;
  return <>
    <p>데모에서 생성한 시뮬레이션 활동입니다. 실제 개발 통계에서 제외됩니다.</p>
    <dl className="overview-metrics"><div><dt>최근 30일 시뮬레이션</dt><dd>{days.filter(day => day.active).length}일</dd></div></dl>
    <h3>최근 30일 시뮬레이션 활동 달력</h3>
    <ol aria-label="최근 30일 시뮬레이션 활동 달력, 한국 시간" className="activity-calendar">
      {days.map(day => <li key={day.date} data-active={day.active}>
        <time dateTime={day.date}>{day.date.slice(5)}</time><span className="sr-only">{day.active ? ' 시뮬레이션 관측' : ' 시뮬레이션 미관측'}</span>
      </li>)}
    </ol>
    <p className="calendar-legend"><span><i data-active="true" /> 시뮬레이션 관측</span><span><i /> 시뮬레이션 미관측</span></p>
  </>;
}

export function DevelopmentOverview({ overview, failed, isDemo, demoCalendar }: {
  overview: Awaited<ReturnType<typeof getDevelopmentOverview>>; failed: boolean; isDemo: boolean; demoCalendar: ActivityCalendar | null;
}) {
  return <section className="overview-panel" aria-labelledby="overview-title">
    <h2 id="overview-title">자동 공개 개발 현황</h2>
    {failed ? <p role="alert">기본 개발 현황을 불러오지 못했습니다.</p> : !overview ? <p>기본 개발 현황 공개 동의 대기 중입니다.</p>
      : isDemo ? <DemoCalendar days={demoCalendar} /> : <>
      <dl className="overview-metrics"><div><dt>마지막 관측 활동일</dt><dd>{overview.last_activity_date ?? '활동 미관측'}</dd></div><div><dt>최근 30일 활동</dt><dd>{overview.activity_days}일</dd></div></dl>
      <h3>최근 30일 활동 달력</h3>
      <ol aria-label="최근 30일 개발 활동 달력, 한국 시간" className="activity-calendar">
        {overview.calendar.map(day => <li key={day.date} data-active={day.active}>
          <time dateTime={day.date}>{day.date.slice(5)}</time><span className="sr-only">{day.active ? ' 활동 관측' : ' 활동 미관측'}</span>
        </li>)}
      </ol>
      <p className="calendar-legend"><span><i data-active="true" /> 활동 관측</span><span><i /> 활동 미관측</span></p>
      <p>활동이 관측되지 않은 날에도 개발이 진행됐을 수 있습니다.</p>
      <DevelopmentDetails overview={overview} />
    </>}
  </section>;
}

export function DevelopmentDetails({ overview, publicView }: {
  overview: NonNullable<Awaited<ReturnType<typeof getDevelopmentOverview>>>; publicView?: boolean;
}) {
  const Heading = publicView ? 'h2' : 'h3';
  return <>
    <Heading>{publicView ? '연동된 개발 도구' : '연동 도구'}</Heading>
    {overview.tools.length ? <ul>{overview.tools.map(({ tool, status }) =>
      <li key={tool}>{toolNames[tool] ?? tool} · {connectionLabels[status] ?? connectionLabels.unknown}</li>)}</ul> : <p>등록된 도구가 없습니다.</p>}
    <Heading>{publicView ? 'AI 활용 현황' : 'AI 활용'}</Heading>
    {overview.ai_activity === 'not_observed' ? <p>AI 활용 관측 데이터가 없습니다. 현재 연동에서 수집된 정보만 표시합니다.</p>
      : <><ul>{overview.ai_activity.map(row => <li key={row.tool}>{toolNames[row.tool] ?? row.tool} · 최근 30일 응답 종료 {row.observed_count}건</li>)}</ul>
        <p>클라이언트에서 보고한 활동이며 조작되거나 누락될 수 있습니다.</p></>}
    {publicView && <p>관측된 도구 활동만 표시합니다. 기록되지 않은 AI 도구의 사용 여부는 확인할 수 없습니다.</p>}
    <Heading>{publicView ? '반복 활동 패턴 분석' : '반복 활동 패턴'}</Heading>
    {overview.patterns === 'not_available' ? <p>패턴 분석은 준비 중입니다.</p> : <PatternResults patterns={overview.patterns} />}
    <p>반복 활동은 정상적인 실행 취소나 디버깅 과정에서도 발생할 수 있습니다.</p>
  </>;
}
