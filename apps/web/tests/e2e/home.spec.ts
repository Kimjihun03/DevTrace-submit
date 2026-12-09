import { expect, test, type Locator } from '@playwright/test';
import sharp from 'sharp';

declare global {
  interface Window { homeMotion: { changes: number; hero: string[] } }
}

const backend = 'http://127.0.0.1:54329';
const id = (n: number) => `e8210000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const names = ['별빛 우체국', '심연의 생존자', '작은 정원', 'DevTrace 데모', '비공개 게임', '예전 활동 게임', '동의 철회 게임'];
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const opacity = (locator: Locator) => locator.evaluate(node => getComputedStyle(node).opacity);
const links = [{ projectId: id(1), kind: 'technical', title: '프레임을 개선하려면 어떻게 할까요?', comments: 12 },
  { projectId: id(2), kind: 'ideas', title: '새로운 정원 테마를 추천해 주세요', comments: 3 },
  { projectId: id(3), kind: 'feedback', title: '초반 난이도 의견을 듣고 싶어요', comments: 1 },
  { projectId: id(4), kind: 'technical', title: '비공개 게시글' },
  { projectId: id(0), kind: 'announcement', title: '공지사항 제외 확인' },
  { projectId: id(6), kind: 'technical', title: '동의 철회 게시글' },
];

test.beforeEach(async ({ request }) => {
  await request.post(`${backend}/__test/reset`);
  await request.post(`${backend}/__test/gallery`, { data: { projects: names.map((name, i) => ({
    id: id(i), name, owner_id: '11111111-1111-4111-8111-111111111111', genre: ['어드벤처', '로그라이크', '시뮬레이션', '액션'][i] ?? '퍼즐',
    developer_name: ['Studio Orbit', 'Abyss Studio', 'Green Room', 'DevTrace'][i],
    visibility: i === 4 ? 'private' : 'public', status: 'developing', is_demo: i === 3,
    cover_path: i === 0 ? `${id(0)}/${id(10)}.webp` : null, followers: i + 1,
    last_activity_date: i === 5 ? '2000-01-01' : i === 6 ? null : today(),
    created_at: `2026-11-${String(12 - i).padStart(2, '0')}T00:00:00Z`,
  })) } });
  await request.post(`${backend}/__test/home-posts`, { data: { withdrawn: [id(6)], posts: links.map((post, i) => ({
    ...post, id: id(20+i), created_at: `2026-11-${String(10+i).padStart(2, '0')}T00:00:00Z`,
  })) } });
});

test('home shows public projects and posts, correct session links and responsive interactions', async ({ page }, info) => {
  await page.route('**/cover?v=*', async route => {
    const body = await sharp('public/default-project-cover.svg').resize(480,270).webp().toBuffer();
    await route.fulfill({ contentType: 'image/webp', body });
  });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/');
  const grid = page.getByRole('list', { name: '최근 활동 프로젝트' });
  const posts = page.getByRole('list', { name: '최근 공개 게시글' });
  const nav = page.getByRole('navigation', { name: '주 메뉴' });
  await expect(grid.getByRole('listitem')).toHaveCount(4);
  await expect(posts.getByRole('listitem')).toHaveCount(3);
  expect(await grid.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length))
    .toBe(info.project.name === 'desktop' ? 4 : info.project.name === 'tablet' ? 2 : 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await expect(grid).toContainText('DEMO');
  await expect(posts).toContainText('댓글 12');
  await expect(posts).toContainText('의견 요청');
  await expect(page.getByText(/비공개 게임|예전 활동 게임|동의 철회 게시글|공지사항 제외 확인/)).toHaveCount(0);
  await expect(nav.getByRole('link', { name: '로그인' })).toHaveAttribute('href', '/auth/login');
  await expect(page.getByRole('link', { name: '개발자로 시작하기' })).toHaveAttribute('href', '/auth/signup');
  const first = grid.getByRole('link', { name: names[0] });
  await first.scrollIntoViewIfNeeded();
  await expect.poll(() => first.locator('img').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  if (info.project.name === 'desktop') {
    await first.hover();
    await expect.poll(() => first.evaluate(node => new DOMMatrix(getComputedStyle(node).transform).m42)).toBe(-4);
    await expect.poll(() => first.locator('img').evaluate(node => new DOMMatrix(getComputedStyle(node).transform).m11)).toBeCloseTo(1.03, 2);
    const firstPost = posts.getByRole('link').first();
    await firstPost.hover();
    await expect(firstPost).toHaveCSS('background-color', 'rgb(28, 41, 34)');
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => scrollTo(0, 0));
  await page.mouse.move(0, 0);
  await page.screenshot({ path: info.outputPath('guest.png'), fullPage: true });
  await posts.getByRole('link').filter({ hasText: links[0].title }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${id(1)}.*post=${id(20)}`));
  await expect(page.getByRole('tab', { name: '커뮤니티' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('공개 게시글 상세 검증')).toBeVisible();
  expect(errors).toEqual([]);

  await page.request.post('/api/auth/login', { headers: { Origin: 'http://127.0.0.1:3100' },
    data: { email: 'a@example.test', password: 'simulation-password' } });
  await page.goto('/');
  await expect(nav.getByRole('link', { name: '내 프로젝트' })).toHaveAttribute('href', '/projects');
  await expect(page.getByRole('link', { name: '내 프로젝트 관리' })).toHaveAttribute('href', '/projects');
  await expect(page.getByRole('link', { name: '새 프로젝트 등록' })).toHaveAttribute('href', '/projects/new');
  await expect(page.getByRole('link', { name: /로그인|회원가입|개발자로 시작하기/ })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('signed-in.png'), fullPage: true });
});

test('hero timing and scroll reveals work once without layout shift or obstructed focus', async ({ page }) => {
  await page.addInitScript(() => {
    const observed = { changes: 0, hero: [] as string[] };
    Object.assign(window, { homeMotion: observed });
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number };
        if (!shift.hadRecentInput) observed.changes += shift.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
    document.addEventListener('animationstart', event => {
      if (event.target instanceof HTMLElement && event.target.hasAttribute('data-hero-enter')) {
        observed.hero.push(event.target.textContent?.trim() ?? '');
      }
    });
  });
  await page.goto('/');
  const hero = page.locator('[data-hero-enter]');
  const timing = await hero.evaluateAll(elements => elements.map(node => {
    const {animationDelay, animationDuration} = getComputedStyle(node);
    return [Number.parseFloat(animationDelay), Number.parseFloat(animationDuration)];
  }));
  expect(timing.slice(0, 5).map(([delay]) => delay)).toEqual([0,.09,.18,.27,.36]);
  expect(Math.max(...timing.map(([delay, duration]) => delay + duration))).toBeLessThanOrEqual(1.2);
  const title = page.getByRole('heading', { level: 1 }).locator('span').first();
  await expect.poll(() => opacity(title)).toBe('1');
  const order = await page.evaluate(() => window.homeMotion.hero);
  expect(order.slice(0, 3)).toEqual(['DEVELOPMENT IN THE OPEN','게임이 만들어지는 과정,','그 자체를 기록하다.']);
  const cta = page.getByRole('link', { name: 'DevTrace 시작하기', exact: true });
  const bottom = cta.locator('xpath=ancestor::*[@data-home-reveal][1]');
  await expect(bottom).toHaveAttribute('data-reveal','pending');
  const steps = page.getByRole('list', { name: '이용 단계' });
  const lastStep = steps.getByRole('listitem').last();
  await expect(lastStep).toHaveAttribute('data-reveal','pending');
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await lastStep.scrollIntoViewIfNeeded();
  await expect(lastStep).toHaveAttribute('data-reveal','shown');
  await expect.poll(() => opacity(lastStep)).toBe('1');
  await page.evaluate(() => scrollTo(0, 0));
  await expect(lastStep).toHaveAttribute('data-reveal','shown');
  await expect.poll(() => opacity(lastStep)).toBe('1');
  await cta.focus();
  await expect(bottom).toHaveAttribute('data-reveal','shown');
  await expect(cta).toHaveCSS('outline-width','2px');
  expect(await page.evaluate(() => window.homeMotion.changes)).toBe(0);
});

test('reduced motion and blocked or late JavaScript keep server content readable', async ({ page, browser }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  expect(await page.locator('[data-hero-enter], [data-home-reveal]').evaluateAll(nodes =>
    nodes.every(node => getComputedStyle(node).animationName === 'none' && getComputedStyle(node).opacity === '1'))).toBeTruthy();
  const offline = await browser.newContext({ javaScriptEnabled: false, viewport: page.viewportSize()! });
  try {
    const initial = await offline.newPage();
    await initial.goto(new URL('/', page.url()).href);
    await expect(initial.getByRole('list',{name:'최근 활동 프로젝트'}).getByRole('listitem')).toHaveCount(4);
    await expect(initial.getByRole('list',{name:'최근 공개 게시글'}).getByRole('listitem')).toHaveCount(3);
    await expect(initial.getByRole('link',{ name:'DevTrace 시작하기' })).toHaveAttribute('href','/auth/signup');
    await expect(initial.locator('[data-reveal="pending"]')).toHaveCount(0);
  } finally { await offline.close(); }

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    const Observer = window.IntersectionObserver;
    window.IntersectionObserver = class extends Observer {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        if (options?.threshold === .12) Object.assign(window, { homeObserverActive: true });
        super(callback, options);
      }
    };
  });
  let resumeScripts!: () => void;
  const gate = new Promise<void>(resolve => { resumeScripts = resolve; });
  await page.route('**/_next/static/**/*.js', async route => { await gate; await route.continue(); });
  try {
    await page.goto('/', { waitUntil: 'commit' });
    const cta = page.getByRole('link', { name: 'DevTrace 시작하기' });
    await cta.scrollIntoViewIfNeeded();
    await expect.poll(() => opacity(cta.locator('xpath=ancestor::*[@data-home-reveal][1]'))).toBe('1');
    resumeScripts();
    await page.waitForFunction(() => 'homeObserverActive' in window);
    await expect(cta).toBeInViewport();
    await expect.poll(() => opacity(cta.locator('xpath=ancestor::*[@data-home-reveal][1]'))).toBe('1');
  } finally {
    resumeScripts();
    await page.unrouteAll({behavior:'wait'});
  }
});
