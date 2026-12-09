import { after } from 'next/server';
import { failure, json } from '@/lib/http';
import { normalizeProjectCover } from '@/lib/normalize-project-cover';
import { coverSizeLabel, maxCoverBytes, maxStoredCoverBytes } from '@/lib/project-cover';
import { cleanupProjectCovers, coverBucket } from '@/lib/project-cover-cleanup.mjs';
import { getProject } from '@/lib/projects';
import { createClient, createServiceClient, requireUser } from '@/lib/supabase/server';
import { HttpError, readBodyBytes, requestOrigin, uuid } from '@/lib/validation';

type Context = { params: Promise<{ id: string }> };
const notFound = () => new HttpError(404, 'NOT_FOUND', '프로젝트 또는 대표 이미지를 찾을 수 없습니다.');

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const client = await createClient();
    const { project } = await getProject(id, client);
    const path = project.cover_path as string | null;
    const version = new URL(request.url).searchParams.get('v');
    if (!path || (version !== null && !path.endsWith(`/${version}`))) throw notFound();
    let { data } = await client.storage.from(coverBucket).download(path);
    if (!data) {
      // Hosted Storage can deny the operation-scoped download even when project RLS allows it.
      const download = await createServiceClient().storage.from(coverBucket).download(path);
      if (!download.data) throw notFound();
      const current = await client.from('projects').select('id').eq('id', id).eq('cover_path', path).maybeSingle();
      if (current.error) throw new HttpError(503, 'DATABASE', '대표 이미지 접근을 확인하지 못했습니다.');
      if (!current.data) throw notFound();
      data = download.data;
    }
    return new Response(data, { headers: {
      'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store', 'Vary': 'Cookie',
      'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
    } });
  } catch (error) { return failure(error); }
}

async function change(request: Request, { params }: Context, upload: boolean) {
  try {
    const { id } = await params;
    if (!uuid(id)) throw notFound();
    if (request.headers.get('origin') !== requestOrigin(request)) {
      throw new HttpError(403, 'ORIGIN', '같은 사이트에서 다시 요청해 주세요.');
    }
    const client = await createClient();
    const owner = await requireUser(client);
    const { data: project, error } = await client.from('projects').select('cover_path').eq('id', id).eq('owner_id', owner.id).maybeSingle();
    if (error) throw new HttpError(503, 'DATABASE', '대표 이미지 설정을 불러오지 못했습니다.');
    if (!project) throw notFound();
    const expectedPath = project.cover_path ?? null;

    let bytes: Uint8Array | undefined;
    if (upload) {
      if (request.headers.has('content-encoding')) throw new HttpError(415, 'FORMAT', '압축된 요청은 지원하지 않습니다.');
      if (Number(request.headers.get('content-length')) > maxCoverBytes) throw new HttpError(413, 'TOO_LARGE', `이미지는 ${coverSizeLabel} 이하여야 합니다.`);
      bytes = await readBodyBytes(request, maxCoverBytes);
    }

    const service = createServiceClient();
    async function update(action: 'reserve' | 'attach' | 'remove' | 'release', path: string | null = null) {
      const result = await service.rpc('change_project_cover', {
        p_project: id, p_owner: owner.id, p_action: action, p_expected: expectedPath, p_path: path,
      });
      if (!result.error) return result.data as string | null;
      if (result.error.code === 'PT404') throw notFound();
      if (result.error.code === 'PT409') throw new HttpError(409, 'CONFLICT', '이미지 상태가 변경됐습니다. 화면을 새로고침한 뒤 다시 시도해 주세요.');
      if (result.error.code === 'PT429') throw new HttpError(429, 'RATE_LIMIT', '이미지 요청이 많습니다. 잠시 후 다시 시도해 주세요.');
      throw new HttpError(503, 'DATABASE', '이미지 설정을 저장하지 못했습니다. 다시 시도해 주세요.');
    }

    let path = null;
    if (bytes) {
      const reserved = await update('reserve');
      if (!reserved) throw new HttpError(503, 'DATABASE', '업로드 경로를 만들지 못했습니다.');
      try {
        const image = await normalizeProjectCover(bytes, request.headers.get('x-image-extension')?.toLowerCase() ?? '',
          request.headers.get('content-type')?.trim().toLowerCase() ?? '');
        if (!image) throw new HttpError(415, 'FORMAT', '열 수 있는 JPG, PNG, WebP 이미지인지 확인해 주세요.');
        if (image.length > maxStoredCoverBytes) throw new HttpError(413, 'TOO_LARGE', '변환한 이미지가 저장 한도를 초과합니다.');
        const saved = await service.storage.from(coverBucket).upload(reserved, image, {
          contentType: 'image/webp', cacheControl: '0', upsert: false,
        });
        if (saved.error) throw new HttpError(503, 'STORAGE', '이미지 업로드에 실패했습니다. 다시 시도해 주세요.');
        path = await update('attach', reserved);
      } catch (error) {
        await update('release', reserved).catch(() => undefined);
        throw error;
      }
    } else await update('remove');
    after(async () => {
      try { await cleanupProjectCovers(service); }
      catch { console.warn('Project cover cleanup will retry.'); }
    });
    return json({ cover_path: path });
  } catch (error) { return failure(error); }
}

export function PUT(request: Request, context: Context) { return change(request, context, true); }
export function DELETE(request: Request, context: Context) { return change(request, context, false); }
