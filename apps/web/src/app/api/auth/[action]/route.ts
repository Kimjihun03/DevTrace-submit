import { createClient } from '@/lib/supabase/server';
import { credentials, HttpError, readJson, requestOrigin } from '@/lib/validation';
import { failure, json } from '@/lib/http';

export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  try {
    const { action } = await params;
    if (!['login', 'signup', 'logout'].includes(action)) throw new HttpError(404, 'NOT_FOUND', '요청을 찾을 수 없습니다.');
    const body = await readJson(request);
    const input = action === 'logout' ? null : credentials(body, action === 'signup');
    if (!input && Object.keys(body).length) throw new HttpError(400, 'INPUT', '입력값을 확인해 주세요.');
    const client = await createClient();
    const { error } = action === 'logout'
      ? await client.auth.signOut({ scope: 'local' })
      : action === 'signup'
        ? await client.auth.signUp({ ...input!, options: { emailRedirectTo: `${requestOrigin(request)}/auth/confirm` } })
        : await client.auth.signInWithPassword(input!);
    if (error) {
      if (error.status === 429) throw new HttpError(429, 'RATE_LIMIT', '요청이 많습니다. 잠시 후 다시 시도해 주세요.');
      if (!error.status || error.status >= 500) throw new HttpError(503, 'AUTH_UNAVAILABLE', '인증 서비스 연결을 확인한 후 다시 시도해 주세요.');
      throw new HttpError(400, 'AUTH_FAILED', action === 'login' ? '이메일·비밀번호 또는 이메일 인증 상태를 확인해 주세요.' : '요청을 처리하지 못했습니다. 입력값과 이메일 인증 상태를 확인해 주세요.');
    }
    return json({ ok: true });
  } catch (error) { return failure(error); }
}
