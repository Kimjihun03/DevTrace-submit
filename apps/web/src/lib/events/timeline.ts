export const eventLabels: Record<string, string> = {
  'script.changed': '스크립트 변경',
  'script.content_revisited': '이전 스크립트 내용 재관측',
  'play.entered': '플레이 시작',
  'play.exited': '플레이 종료',
  'recording.started': '수집 시작',
  'recording.stopped': '수집 중지',
};

export type TimelineEvent = {
  id: string; kind: string; source: string; occurred_at: string; received_at: string;
};

function timestamp(value: string) {
  // Keep PostgreSQL microseconds even though Date truncates to milliseconds.
  const milliseconds = Date.parse(value);
  const micros = (value.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0').slice(3, 6);
  return milliseconds * 1000 + Number(micros);
}

export function compareEvents(a: TimelineEvent, b: TimelineEvent) {
  return timestamp(b.received_at) - timestamp(a.received_at) || b.id.localeCompare(a.id);
}

export function mergeEvents(previous: TimelineEvent[], incoming: TimelineEvent[]) {
  return [...new Map([...previous, ...incoming].map(event => [event.id, event])).values()].sort(compareEvents);
}
