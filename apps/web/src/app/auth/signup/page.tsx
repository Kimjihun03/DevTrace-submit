import { AuthForm } from '../auth-form';
import { AuthShell } from '../auth-shell';
import { supabaseConfig } from '@/lib/supabase/config';
export default function Signup() {
  return <AuthShell signup><AuthForm signup configured={!!supabaseConfig()} /></AuthShell>;
}
