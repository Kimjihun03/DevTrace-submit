import { getDevelopmentOverview } from '@/lib/development-overview';
import { failure, json } from '@/lib/http';
import { HttpError } from '@/lib/validation';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const overview = await getDevelopmentOverview((await params).id);
    if (!overview) throw new HttpError(404, 'NOT_FOUND', '공개된 기본 개발 현황을 찾을 수 없습니다.');
    return json({ overview });
  } catch (error) { return failure(error); }
}
