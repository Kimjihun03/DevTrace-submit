import { HttpError, uuid } from '@/lib/validation';

const eventKinds = new Set(['script.changed', 'play.entered', 'play.exited', 'recording.started', 'recording.stopped', 'script.content_revisited']);
const eventFields = new Set(['event_id', 'kind', 'occurred_at', 'asset_ref']);
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?Z$/;

export function parseEventBatch(body: Record<string, unknown>) {
  if (Object.keys(body).length !== 2 || body.schema_version !== 1 || !Array.isArray(body.events) || !body.events.length || body.events.length > 50) {
    throw new HttpError(400, 'BATCH', '버전 1 이벤트를 한 번에 1~50개 전송해 주세요.');
  }
  const now = Date.now();
  return body.events.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new HttpError(400, 'EVENT', '이벤트 형식이 올바르지 않습니다.');
    const event = entry as Record<string, unknown>;
    const { event_id, kind, occurred_at, asset_ref } = event;
    if (Object.keys(event).some(key => !eventFields.has(key)) || !uuid(event_id) || typeof kind !== 'string' || !eventKinds.has(kind)
      || (('asset_ref' in event || kind === 'script.content_revisited') && !uuid(asset_ref))
      || typeof occurred_at !== 'string' || !utc.test(occurred_at)) {
      throw new HttpError(400, 'EVENT', '이벤트 ID, 유형 및 UTC 시각을 확인해 주세요.');
    }
    const instant = Date.parse(occurred_at);
    if (!Number.isFinite(instant) || new Date(instant).toISOString().slice(0, 19) !== occurred_at.slice(0, 19)
      || instant < now - 7 * 86400000 || instant > now + 300000) {
      throw new HttpError(400, 'EVENT_TIME', '발생 시각과 컴퓨터 시간을 확인해 주세요.');
    }
    return { event_id, kind, occurred_at, asset_ref: asset_ref ?? null };
  });
}
