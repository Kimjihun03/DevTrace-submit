import { getProject } from '@/lib/projects';
import { failure, json } from '@/lib/http';
import { overviewConsentVersion } from '@/lib/publication';
import { createClient, requireUser } from '@/lib/supabase/server';
import { HttpError, readJson, uuid } from '@/lib/validation';
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { const { project } = await getProject((await params).id); return json({ project }); }
  catch (error) { return failure(error); }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!uuid(id)) throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
    const input = await readJson(request);
    if (Object.keys(input).some(key => key !== 'visibility' && key !== 'overview_consent_version') ||
      (input.visibility !== 'private' && input.visibility !== 'public')) {
      throw new HttpError(400, 'INPUT', '공개 범위를 확인해 주세요.');
    }
    const client = await createClient();
    await requireUser(client);
    if (input.visibility === 'public' && input.overview_consent_version !== overviewConsentVersion) {
      throw new HttpError(422, 'CONSENT', '기본 개발 현황 자동 공개에 동의해 주세요.');
    }
    const { error } = await client.rpc('set_project_publication', {
      p_project_id: id, p_visibility: input.visibility,
      p_consent_version: input.visibility === 'public' ? overviewConsentVersion : null,
    });
    if (error?.code === 'PT404') throw new HttpError(404, 'NOT_FOUND', '프로젝트를 찾을 수 없습니다.');
    if (error?.code === 'PT422') throw new HttpError(422, 'CONSENT', '기본 개발 현황 자동 공개에 동의해 주세요.');
    if (error) throw new HttpError(503, 'DATABASE', '공개 설정을 변경하지 못했습니다.');
    return json({ visibility: input.visibility });
  } catch (error) { return failure(error); }
}
