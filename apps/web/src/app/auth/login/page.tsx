import { redirect } from 'next/navigation';
import { AuthForm } from '../auth-form';
import { AuthShell } from '../auth-shell';
import { supabaseConfig } from '@/lib/supabase/config';
import { getOptionalUser } from '@/lib/supabase/server';
import { loginReturn } from '@/lib/login-return';
import { ErrorState } from '../../ui-state';
export default async function Login({ searchParams }: { searchParams: Promise<{ confirmation?: string; returnTo?: string }> }) {
  const { confirmation, returnTo } = await searchParams;
  const destination = loginReturn(returnTo) ?? '/projects';
  const user = await getOptionalUser().catch(() => undefined);
  if (user) redirect(destination);
  return <AuthShell>
    {user === undefined && <ErrorState title="인증 상태를 확인하지 못했습니다." />}
    <AuthForm signup={false} configured={!!supabaseConfig()} confirmationFailed={confirmation === 'failed'} destination={destination} />
  </AuthShell>;
}
