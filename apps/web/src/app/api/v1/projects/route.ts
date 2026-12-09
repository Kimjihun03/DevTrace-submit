import { createClient, requireUser } from '@/lib/supabase/server';
import { HttpError, projectInput, readJson } from '@/lib/validation';
import { failure, json } from '@/lib/http';
import { listProjects, projectFields } from '@/lib/projects';
import { overviewConsentVersion } from '@/lib/publication';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    return json(await listProjects(url.searchParams.get('scope'), url.searchParams.get('cursor')));
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    const input = projectInput(await readJson(request));
    const client = await createClient();
    await requireUser(client);
    if (input.visibility === 'public' && input.overviewConsentVersion !== overviewConsentVersion) {
      throw new HttpError(422, 'CONSENT', '기본 개발 현황 자동 공개에 동의해 주세요.');
    }
    const { data, error } = await client.rpc('create_project', {
      p_request_id: input.request_id, p_name: input.name, p_description: input.description,
      p_genre: input.genre, p_status: input.status, p_visibility: input.visibility,
      ...(input.visibility === 'public' ? { p_consent_version: overviewConsentVersion } : {}),
    }).select(projectFields).single();
    if (error) {
      if (error.code === 'PT429') throw new HttpError(429, 'RATE_LIMIT', '등록 한도에 도달했습니다. 분당 5개, 계정당 총 100개까지 등록할 수 있습니다.');
      if (error.code === 'PT409') throw new HttpError(409, 'CONFLICT', '이 요청은 이미 다른 내용으로 등록되었습니다. 목록을 확인한 후 새 등록 화면을 열어 주세요.');
      if (error.code === 'PT401' || error.code === '42501') throw new HttpError(401, 'AUTH', '로그인을 확인해 주세요.');
      if (error.code === 'PT400') throw new HttpError(400, 'INPUT', '입력값을 확인해 주세요.');
      if (error.code === 'PT422') throw new HttpError(422, 'CONSENT', '기본 개발 현황 자동 공개에 동의해 주세요.');
      throw new HttpError(503, 'DATABASE', '등록하지 못했습니다. DB 적용 상태와 연결을 확인한 후 같은 내용으로 다시 시도해 주세요.');
    }
    return json({ project: data }, 201);
  } catch (error) { return failure(error); }
}
