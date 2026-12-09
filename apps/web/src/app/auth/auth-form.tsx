'use client';

import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import styles from '../form-surface.module.css';
import { EmptyState } from '../ui-state';

export function AuthForm({ signup, configured, confirmationFailed, destination = '/projects' }: {
  signup: boolean; configured: boolean; confirmationFailed?: boolean; destination?: string;
}) {
  const router = useRouter();
  const submitting = useRef(false);
  const confirmationInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [emailError, setEmailError] = useState(false);
  const [sent, setSent] = useState(false);
  const [visible, setVisible] = useState(false);
  const [mismatch, setMismatch] = useState(false);

  function comparePasswords(form: HTMLFormElement) {
    const data = new FormData(form);
    setMismatch(Boolean(data.get('confirmation')) && data.get('password') !== data.get('confirmation'));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !configured) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    if (signup && data.get('password') !== data.get('confirmation')) {
      setMismatch(true);
      confirmationInput.current?.focus();
      return;
    }
    submitting.current = true;
    let navigating = false;
    setBusy(true); setMessage(''); setEmailError(false);
    try {
      const response = await fetch(`/api/auth/${signup ? 'signup' : 'login'}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: data.get('email'), password: data.get('password') }),
      });
      const result = await response.json();
      if (!response.ok) {
        setEmailError(result.error?.code === 'EMAIL');
        setMessage(result.error?.message ?? '다시 시도해 주세요.');
        return;
      }
      form.reset();
      if (signup) setSent(true);
      else { navigating = true; router.replace(destination); router.refresh(); }
    } catch { setMessage('연결을 확인한 후 다시 시도해 주세요.'); }
    finally { if (!navigating) { submitting.current = false; setBusy(false); } }
  }
  if (sent) return <section className={`${styles.panel} ${styles.enter}`} aria-labelledby="signup-next">
    <h2 id="signup-next">받은 편지함을 확인해 주세요</h2>
    <p role="status" className={styles.status}>가입 가능한 주소라면 인증 메일이 발송됩니다. 메일의 인증 링크를 열어 가입을 완료하세요. 메일이 보이지 않으면 스팸함도 확인해 주세요.</p>
    <Link className={`${styles.button} ${styles.primary} ${styles.wide}`} href="/auth/login">로그인</Link>
  </section>;
  return <form onSubmit={submit} className={styles.panel} aria-busy={busy}>
    <nav className={styles.tabs} aria-label="인증 메뉴">
      <Link href="/auth/login" aria-current={signup ? undefined : 'page'}>로그인</Link>
      <Link href="/auth/signup" aria-current={signup ? 'page' : undefined}>회원가입</Link>
    </nav>
    {confirmationFailed && !message && <EmptyState compact icon="error" title="인증 링크가 잘못되었거나 만료되었습니다."
      description="이메일 인증 상태를 확인해 주세요." />}
    {!configured && <EmptyState compact icon="error" title="인증 서비스를 사용할 수 없습니다." description="잠시 후 다시 시도해 주세요." />}
    <label className={styles.field} htmlFor="auth-email">이메일</label>
    <input id="auth-email" name="email" type="email" autoComplete="email" maxLength={254} required
      placeholder="name@example.com" aria-invalid={emailError || undefined} aria-describedby={emailError ? 'auth-message' : undefined}
      readOnly={busy} onChange={() => { if (emailError) { setEmailError(false); setMessage(''); } }} />
    <label className={styles.field} htmlFor="auth-password">비밀번호</label>
    <div className={styles.password}>
      <input id="auth-password" name="password" type={visible ? 'text' : 'password'}
        autoComplete={signup ? 'new-password' : 'current-password'} minLength={signup ? 12 : 1} maxLength={128}
        required readOnly={busy} placeholder="비밀번호 입력" aria-describedby={signup ? 'password-help' : undefined}
        onChange={event => { if (signup && event.currentTarget.form) comparePasswords(event.currentTarget.form); }} />
      <button className={styles.button} type="button" aria-label="비밀번호 표시" aria-pressed={visible}
        onClick={() => setVisible(!visible)}>{visible ? '숨기기' : '표시'}</button>
    </div>
    {signup && <>
      <p id="password-help" className={styles.hint}>비밀번호는 12~128자입니다. 이메일 인증 후 로그인할 수 있습니다.</p>
      <label className={styles.field} htmlFor="auth-confirmation">비밀번호 확인</label>
      <input ref={confirmationInput} id="auth-confirmation" name="confirmation" type="password" autoComplete="new-password"
        maxLength={128} required readOnly={busy} placeholder="비밀번호 다시 입력" aria-invalid={mismatch || undefined}
        aria-describedby={mismatch ? 'password-mismatch' : undefined}
        onChange={event => { if (event.currentTarget.form) comparePasswords(event.currentTarget.form); }} />
      {mismatch && <p id="password-mismatch" role="alert" className={styles.error}>비밀번호가 일치하지 않습니다.</p>}
    </>}
    {message && <p id="auth-message" role="alert" className={styles.error}>{message}</p>}
    <button className={`${styles.button} ${styles.primary} ${styles.wide}`} type="submit" disabled={busy || !configured}>
      {busy ? '처리 중…' : signup ? '회원가입' : '로그인'} {!busy && <span aria-hidden="true">→</span>}
    </button>
    {busy && <p role="status" className={styles.hint}>{signup ? '가입 정보를 확인하고 있습니다.' : '로그인 중입니다.'}</p>}
  </form>;
}
