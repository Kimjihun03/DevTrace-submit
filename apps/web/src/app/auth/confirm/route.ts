import { createClient } from '@/lib/supabase/server';
import { NextResponse } from 'next/server';
import { requestOrigin } from '@/lib/validation';

const credential = /^[a-zA-Z0-9_-]{20,256}$/;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const codes = url.searchParams.getAll('code');
  const hashes = url.searchParams.getAll('token_hash');
  const types = url.searchParams.getAll('type');
  const pkce = codes.length === 1 && !hashes.length && !types.length && credential.test(codes[0]);
  const email = hashes.length === 1 && !codes.length && types.length === 1 && types[0] === 'email' && credential.test(hashes[0]);
  let valid = false;
  if (pkce || email) {
    try {
      const client = await createClient();
      const { data, error } = pkce
        ? await client.auth.exchangeCodeForSession(codes[0])
        : await client.auth.verifyOtp({ token_hash: hashes[0], type: 'email' });
      valid = !error && !!data.session;
    } catch { /* Never include confirmation tokens in errors. */ }
  }
  const response = NextResponse.redirect(new URL(valid ? '/projects' : '/auth/login?confirmation=failed', requestOrigin(request)), 303);
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
