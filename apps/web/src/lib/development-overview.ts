import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { HttpError, uuid } from '@/lib/validation';

type PatternStatus = 'observed' | 'not_observed' | 'insufficient_data';
export type DevelopmentPatterns = {
  version: number;
  starts_at: string;
  ends_at: string;
  total_changes: number;
  identifiable_changes: number;
  identifiable_percent: number | null;
  delayed_events: number;
  clock_excluded_events: number;
  rules: Record<'rapid_edits' | 'edit_concentration' | 'rapid_play' | 'content_revisits', PatternStatus>;
};

export type ActivityCalendar = { date: string; active: boolean }[];

type Overview = {
  last_activity_date: string | null;
  activity_days: number;
  calendar: ActivityCalendar;
  tools: { tool: string; status: string }[];
  ai_activity: 'not_observed' | { tool: string; observed_count: number }[];
  patterns: 'not_available' | DevelopmentPatterns;
};

export async function getDevelopmentOverview(id: string): Promise<Overview | null> {
  if (!uuid(id)) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
  const client = await createClient();
  const { data, error } = await client.rpc('public_development_overview', { p_project_id: id });
  if (error) throw new HttpError(503, 'DATABASE', '기본 개발 현황을 불러오지 못했습니다.');
  return data;
}

export async function getDemoActivityCalendar(id: string): Promise<ActivityCalendar | null> {
  if (!uuid(id)) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
  const client = await createClient();
  const { data, error } = await client.rpc('demo_activity_calendar', { p_project_id: id });
  if (error) throw new HttpError(503, 'DATABASE', '시뮬레이션 활동을 불러오지 못했습니다.');
  return data;
}
