'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { overviewConsentVersion, overviewDisclosure } from '@/lib/publication';
import { uploadProjectCover } from '@/lib/upload-project-cover';
import { HttpError } from '@/lib/validation';
import { CoverPicker, type CoverSelection } from '../cover-picker';
import styles from '../../form-surface.module.css';
import { AuthRequired } from '../../ui-state';

function validGameLink(value: string) {
  const input = value.trim();
  if (!input) return true;
  if (!URL.canParse(input)) return false;
  const url = new URL(input);
  return url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.') && url.href.length <= 2000;
}

async function save(path: string, method: 'POST' | 'PATCH', body: Record<string, unknown>) {
  const response = await fetch(path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new HttpError(response.status, 'REGISTRATION', result.error?.message ?? '등록하지 못했습니다. 다시 시도해 주세요.');
  return result;
}

const genres = ['액션', '로그라이크', 'RPG', '어드벤처', '시뮬레이션', '퍼즐', '기타'];

export function ProjectForm({ demoEnabled }: { demoEnabled: boolean }) {
  const router = useRouter();
  const requestId = useRef<string | null>(null);
  const submitting = useRef(false);
  const demoPublished = useRef(false);
  const savedLink = useRef('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; stage: 'project' | 'link' | 'cover'; expired?: boolean }>();
  const [isDemo, setIsDemo] = useState(false);
  const [name, setName] = useState('');
  const [gameLink, setGameLink] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');
  const [consent, setConsent] = useState(false);
  const [selection, setSelection] = useState<CoverSelection>();
  const [createdId, setCreatedId] = useState<string>();
  const [progress, setProgress] = useState<number>();
  const blocked = !isDemo && !name.trim() ? '프로젝트 이름을 입력하면 등록할 수 있습니다.'
    : !validGameLink(gameLink) ? '게임플레이 링크를 확인해 주세요.'
      : visibility === 'public' && !consent ? '공개 프로젝트를 등록하려면 기본 개발 현황 공개에 동의해 주세요.' : '';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || blocked) return;
    submitting.current = true;
    requestId.current ??= crypto.randomUUID();
    const data = new FormData(event.currentTarget);
    const consentField = visibility === 'public' && consent ? { overview_consent_version: overviewConsentVersion } : {};
    let id = createdId;
    let stage: NonNullable<typeof error>['stage'] = 'project';
    let navigating = false;
    setBusy(true); setError(undefined); setProgress(undefined);
    try {
      if (!id) {
        const result = isDemo
          ? await save('/api/v1/demo', 'POST', { request_id: requestId.current })
          : await save('/api/v1/projects', 'POST', { request_id: requestId.current, name, description: data.get('description'),
            genre: data.get('genre'), status: data.get('status'), visibility, ...consentField });
        id = result.project.id as string;
        setCreatedId(id);
      }
      if (isDemo && visibility === 'public' && !demoPublished.current) {
        await save(`/api/v1/projects/${id}`, 'PATCH', { visibility, ...consentField });
        demoPublished.current = true;
      }
      const nextLink = gameLink.trim();
      if (nextLink !== savedLink.current) {
        stage = 'link';
        await save(`/api/v1/projects/${id}/play-link`, 'PATCH', { url: nextLink });
        savedLink.current = nextLink;
      }
      if (selection) {
        stage = 'cover';
        setProgress(0);
        await uploadProjectCover(id, selection.file, setProgress);
      }
      navigating = true;
      router.push(`/projects/${id}`); router.refresh();
    } catch (failure) {
      const expired = failure instanceof HttpError && failure.status === 401;
      const detail = expired ? '로그인 세션을 확인해 주세요. 다시 로그인한 뒤 등록을 이어갈 수 있습니다.'
        : failure instanceof HttpError || stage === 'cover' && failure instanceof Error ? failure.message
          : '연결을 확인한 후 같은 내용으로 다시 시도해 주세요. 입력은 유지됩니다.';
      setError({ text: id ? `프로젝트를 등록했습니다. ${detail}` : detail, stage, expired });
    } finally {
      if (!navigating) { submitting.current = false; setBusy(false); }
    }
  }

  return <form onSubmit={submit} className={styles.panel} aria-busy={busy}>
    <section className={styles.section} aria-labelledby="new-project-info">
      <h2 id="new-project-info">기본 정보</h2>
      <p className={styles.field}>대표 이미지 <small>선택</small></p>
      <CoverPicker selection={selection} onSelect={setSelection} disabled={busy} inlinePreview />
      <fieldset hidden={isDemo} disabled={busy || Boolean(createdId) || isDemo}>
        <label className={styles.field} htmlFor="project-name">프로젝트 이름</label>
        <input id="project-name" name="name" value={name} maxLength={100} required placeholder="게임의 이름을 입력하세요."
          onChange={event => setName(event.target.value)} />
        <label className={styles.field} htmlFor="project-genre">장르</label>
        <input id="project-genre" name="genre" list="project-genres" maxLength={80} placeholder="장르를 입력하거나 선택하세요." />
        <datalist id="project-genres">{genres.map(genre => <option key={genre} value={genre} />)}</datalist>
        <label className={styles.field} htmlFor="project-description">소개</label>
        <textarea id="project-description" name="description" maxLength={5000} rows={4} placeholder="어떤 게임을 만들고 있는지 소개해 주세요." />
        <label className={styles.field} htmlFor="project-status">개발 상태</label>
        <select id="project-status" name="status" defaultValue="planning">
          <option value="planning">기획 중</option><option value="developing">개발 중</option><option value="testing">테스트 중</option>
          <option value="released">출시</option><option value="paused">중단</option>
        </select>
      </fieldset>
      {isDemo && <div className={styles.note}><strong>DevTrace 데모</strong>
        <p>체험용 프로젝트는 기본 이름과 기획 중 상태로 등록됩니다.</p></div>}
      <label className={styles.field} htmlFor="project-game-link">게임플레이 링크</label>
      <input id="project-game-link" type="url" name="game_url" value={gameLink} maxLength={2000} placeholder="https://"
        readOnly={busy} aria-describedby={error?.stage === 'link' && !error.expired ? 'game-link-help project-error' : 'game-link-help'}
        aria-invalid={!validGameLink(gameLink) || undefined} onChange={event => setGameLink(event.target.value)} />
      <p id="game-link-help" className={validGameLink(gameLink) ? styles.hint : styles.error}>
        {validGameLink(gameLink) ? '선택 항목입니다. 플레이 가능한 게임이 있다면 HTTPS 링크를 입력하세요.'
          : '계정 정보가 포함되지 않은 HTTPS 게임 링크를 입력해 주세요.'}</p>
    </section>
    <fieldset className={styles.section} disabled={busy || Boolean(createdId)}>
      <legend>프로젝트 유형</legend>
      <div className={styles.choices}>
        <label className={styles.choice}><input type="radio" name="type" checked={!isDemo} onChange={() => setIsDemo(false)} />
          <span><strong>실제 프로젝트</strong><small>개발 도구를 연동하고 실제 개발 활동을 기록합니다.</small></span></label>
        {demoEnabled && <label className={styles.choice}><input type="radio" name="type" checked={isDemo} onChange={() => setIsDemo(true)} />
          <span><strong>DEMO 프로젝트</strong><small>시뮬레이션으로 DevTrace를 체험합니다. 기록은 실제 개발 활동 통계에서 제외됩니다.</small></span></label>}
      </div>
    </fieldset>
    <fieldset className={styles.section} disabled={busy || Boolean(createdId)}>
      <legend>공개 범위</legend>
      <div className={styles.choices}>
        <label className={styles.choice}><input type="radio" name="visibility" value="public" checked={visibility === 'public'}
          onChange={() => { setVisibility('public'); setConsent(false); }} />
          <span><strong>공개 프로젝트</strong><small>다른 사용자가 프로젝트와 공개 개발 현황을 확인할 수 있습니다.</small></span></label>
        <label className={styles.choice}><input type="radio" name="visibility" value="private" checked={visibility === 'private'}
          onChange={() => { setVisibility('private'); setConsent(false); }} />
          <span><strong>비공개 프로젝트</strong><small>프로젝트 소유자만 열람할 수 있습니다.</small></span></label>
      </div>
      {visibility === 'public' && <div className={`${styles.note} ${styles.enter}`}>
        <strong>자동 공개 개발 현황 안내</strong>
        <p id="project-disclosure">{overviewDisclosure} 프로젝트 정보와 대표 이미지도 표시됩니다.</p>
        <p>소스 코드 원문과 내부 파일명은 수집하지 않습니다. 원본 개발 기록은 소유자만 열람할 수 있습니다.</p>
        <label><input name="overview_consent" type="checkbox" required checked={consent}
          aria-describedby="project-disclosure" onChange={event => setConsent(event.target.checked)} /> 기본 개발 현황 자동 공개에 동의합니다.</label>
      </div>}
    </fieldset>
    {blocked && <p id="project-requirement" className={styles.hint}>{blocked}</p>}
    {busy && progress !== undefined && <progress className={styles.progress} aria-label="대표 이미지 업로드" max={100} value={progress} />}
    {busy && <p role="status" className={styles.status}>{progress === undefined ? '프로젝트를 등록하고 있습니다…'
      : progress < 100 ? '이미지 업로드 중…' : '이미지 확인 및 저장 중…'}</p>}
    {error?.expired ? <AuthRequired expired returnTo={createdId ? `/projects/${createdId}?section=settings` : '/projects/new'}
      description={createdId ? '프로젝트를 등록했습니다. 다시 로그인하면 같은 프로젝트 설정에서 이미지를 선택하고 저장할 수 있습니다.' : undefined} /> :
      error && <p id="project-error" role="alert" className={styles.error}>{error.text}</p>}
    <div className={styles.actions}>
      {!busy && (createdId ? <Link className={styles.button} href={`/projects/${createdId}`}>등록된 프로젝트로 이동</Link>
        : <Link className={styles.button} href="/projects">취소</Link>)}
      <button className={`${styles.button} ${styles.primary}`} type="submit" disabled={busy || Boolean(blocked)}
        aria-describedby={blocked ? 'project-requirement' : undefined}>
        {busy ? '등록 중…' : createdId ? error?.stage === 'cover' && selection ? '이미지 다시 등록' : '이어서 등록' : '프로젝트 등록'}
      </button>
    </div>
    <p className={styles.hint}>{isDemo ? '등록 후 관리 화면의 개요에서 전체 기록 보기를 열어 시뮬레이션을 실행할 수 있습니다.'
      : '등록 후 관리 화면의 도구 연동 메뉴에서 개발 도구를 연결할 수 있습니다.'}</p>
  </form>;
}
