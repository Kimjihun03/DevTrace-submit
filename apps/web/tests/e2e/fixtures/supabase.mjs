// SIMULATION ONLY. Tests web/SDK behavior, never PostgreSQL GRANT or RLS.
import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";

const accounts = new Map([
  ["a@example.test", "11111111-1111-4111-8111-111111111111"],
  ["b@example.test", "22222222-2222-4222-8222-222222222222"],
]);
const sessions = new Map();
const projects = new Map();
const overviewConsents = new Set();
const connections = new Map();
const events = new Map();
const demoEvents = new Map();
const dashboards = new Set();
const longDevlogs = new Map();
const boardPosts = new Map();
const boardComments = new Map();
const following = new Set();
const communityMessages = [];
const coverObjects = new Map();
const coverCleanup = new Set();
const koreanDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
let failNext = false;
let rejectAuth = false;
let authFailure;
let communityReads = 0;
let expireNextLogin = false;
let signupChallenge;
let failCoverStage;
let galleryDelay = 0;
let galleryFailure = false;
let myProjectsDelay = 0;
let myProjectsFailure = false;

function user(email) {
  return { id: accounts.get(email), email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
}

function session(email, expiresIn = 3600) {
  const value = user(email);
  const expiry = Math.floor(Date.now() / 1000) + expiresIn;
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: value.id, exp: expiry, aud: "authenticated", role: "authenticated", session_id: randomUUID() })}.simulation`;
  const refresh = randomUUID();
  sessions.set(token, value);
  sessions.set(refresh, value);
  return { access_token: token, token_type: "bearer", expires_in: expiresIn, expires_at: expiry, refresh_token: refresh, user: value };
}

createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1:54329");
  const send = (status, body) => {
    response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "http://127.0.0.1:3100", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" });
    response.end(JSON.stringify(body));
  };
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    const token = (request.headers.authorization ?? "").replace(/^Bearer /i, "");
    const current = sessions.get(token);
    if (url.pathname.startsWith('/storage/v1/object/project-covers/')) {
      const path = url.pathname.slice('/storage/v1/object/project-covers/'.length);
      if (request.method === 'POST') {
        if (request.headers.apikey !== 'sb_secret_simulation') return send(403, {});
        if (failCoverStage === 'upload') { failCoverStage = undefined; return send(500, { message: 'Simulated upload failure' }); }
        coverObjects.set(path, bytes);
        return send(200, { Id: randomUUID(), Key: path });
      }
      const project = projects.get(path.split('/')[0]);
      const content = coverObjects.get(path);
      const server = request.headers.apikey === 'sb_secret_simulation';
      if (failCoverStage === 'withdraw' && project && server) { project.visibility = 'private'; failCoverStage = undefined; }
      if (!content || (!server && (failCoverStage === 'withdraw' || project?.cover_path !== path ||
        (project.visibility !== 'public' && project.owner_id !== current?.id)))) {
        return send(404, { message: 'Cover unavailable' });
      }
      response.writeHead(200, { 'Content-Type': 'image/webp' });
      response.end(content);
      return;
    }
    const body = bytes.length ? JSON.parse(bytes.toString('utf8')) : {};

    if (request.method === 'OPTIONS') return send(204, null);
    if (url.pathname === "/health") return send(200, { simulation: true });
    if (url.pathname === "/__test/reset") {
      sessions.clear(); projects.clear(); overviewConsents.clear(); connections.clear(); events.clear(); demoEvents.clear(); dashboards.clear(); boardPosts.clear(); failNext = false; rejectAuth = false; expireNextLogin = false; signupChallenge = undefined;
      boardComments.clear(); following.clear(); communityMessages.length = 0;
      coverObjects.clear(); coverCleanup.clear(); failCoverStage = undefined;
      longDevlogs.clear();
      communityReads = 0; authFailure = undefined;
      galleryDelay = 0; galleryFailure = false;
      myProjectsDelay = 0; myProjectsFailure = false;
      return send(200, { simulation: true });
    }
    if (url.pathname === '/__test/my-projects') {
      for (const project of body.projects ?? []) {
        projects.set(project.id, { description: '', status: 'developing', genre: '', ...project });
        if (project.visibility === 'public') overviewConsents.add(project.id);
      }
      myProjectsDelay = body.delay ?? 0;
      myProjectsFailure = body.fail ?? false;
      return send(200, {});
    }
    if (url.pathname === '/__test/gallery') {
      for (const project of body.projects ?? []) {
        projects.set(project.id, { description: '', status: 'developing', genre: '', ...project });
        if (project.visibility === 'public') overviewConsents.add(project.id);
      }
      galleryDelay = body.delay ?? 0;
      galleryFailure = body.fail ?? false;
      return send(200, {});
    }
    if (url.pathname === '/__test/gallery-remove') {
      if (body.remove) projects.delete(body.id);
      else projects.get(body.id).visibility = 'private';
      return send(200, {});
    }
    if (url.pathname === '/__test/auth-failure') { authFailure = body.failure; return send(200, {}); }
    if (url.pathname === '/__test/community-reads') return send(200, { count: communityReads });
    if (url.pathname === '/__test/home-posts') {
      for (const { projectId, comments, ...post } of body.posts) {
        const items = boardPosts.get(projectId) ?? [];
        items.push({ closed: false, body: '공개 게시글 상세 검증', ...post });
        boardPosts.set(projectId, items);
        boardComments.set(post.id, Array.from({length: comments ?? 0}, () => ({
          id: randomUUID(), body: '검증 댓글', created_at: post.created_at,
        })));
      }
      for (const id of body.withdrawn ?? []) overviewConsents.delete(id);
      return send(200, {});
    }
    if (url.pathname === '/__test/dashboard' && request.method === 'POST') {
      if (!projects.has(body.id)) return send(404, {});
      dashboards.add(body.id);
      return send(200, {});
    }
    if (url.pathname === "/__test/fail-next") { failNext = true; return send(200, {}); }
    if (url.pathname === '/__test/long-devlogs') {
      const row = (title, visibility, created_at, published_at) => ({
        id: randomUUID(), title, visibility, created_at, published_at, author_kind: 'developer', body: 'Test',
      });
      const logs = [
        row('Oldest published log', 'public', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        row('Recently published old draft', 'public', '2025-01-01T00:00:00Z', '2026-03-01T00:00:00Z'),
        ...Array.from({ length: 49 }, (_, index) => row(`Published ${index}`, 'public', '2026-02-01T00:00:00Z', '2026-02-01T00:00:00.123456+00:00')),
        ...Array.from({ length: 50 }, (_, index) => row(`Draft ${index}`, 'private', '2026-04-01T00:00:00Z', null)),
      ];
      longDevlogs.set(body.id, body.count === undefined ? logs : logs.filter(log => log.visibility === 'public').slice(0, body.count));
      return send(200, {});
    }
    if (url.pathname === '/rest/v1/rpc/set_devlog_publication') {
      const projectId = [...longDevlogs.keys()].find(id => longDevlogs.get(id).some(log => log.id === body.p_id));
      const log = longDevlogs.get(projectId)?.find(row => row.id === body.p_id);
      if (!log || !current || projects.get(projectId)?.owner_id !== current.id) return send(404, { code: 'PT404' });
      log.visibility = body.p_publish ? 'public' : 'private';
      log.published_at = body.p_publish ? new Date().toISOString() : null;
      return send(200, log);
    }
    if (url.pathname === '/__test/fail-cover') { failCoverStage = body.stage; return send(200, {}); }
    if (url.pathname === '/rest/v1/rpc/change_project_cover') {
      if (request.headers.apikey !== 'sb_secret_simulation') return send(403, {});
      const project = projects.get(body.p_project);
      if (!project || project.owner_id !== body.p_owner) return send(404, { code: 'PT404' });
      if ((project.cover_path ?? null) !== body.p_expected) return send(409, { code: 'PT409' });
      if (body.p_action === 'release') return send(200, null);
      if (body.p_action === 'reserve') return failCoverStage === 'limit' ? send(429, { code: 'PT429' })
        : send(200, `${project.id}/${randomUUID()}.webp`);
      if (failCoverStage === 'attach' && body.p_action === 'attach') {
        failCoverStage = undefined;
        return send(500, { code: 'SIMULATION_UNAVAILABLE' });
      }
      if (project.cover_path) coverCleanup.add(project.cover_path);
      project.cover_path = body.p_action === 'attach' ? body.p_path : null;
      return send(200, project.cover_path);
    }
    if (url.pathname === '/rest/v1/rpc/claim_project_cover_cleanup') return send(200, [...coverCleanup]);
    if (url.pathname === '/rest/v1/rpc/confirm_project_cover_cleanup') {
      body.p_paths.forEach(path => coverCleanup.delete(path));
      return send(204, null);
    }
    if (url.pathname === '/storage/v1/object/project-covers' && request.method === 'DELETE') {
      body.prefixes.forEach(path => coverObjects.delete(path));
      return send(200, []);
    }
    if (url.pathname === '/rest/v1/rpc/explore_public_gallery') {
      if (galleryDelay) await new Promise(resolve => setTimeout(resolve, galleryDelay));
      if (galleryFailure) return send(503, { code: 'SIMULATION_UNAVAILABLE' });
      const eligible = [...projects.values()].filter(project => project.visibility === 'public');
      const query = body.p_query.toLowerCase();
      const matches = eligible.filter(project =>
        (body.p_mode === 'all' || Boolean(project.is_demo) === (body.p_mode === 'demo')) &&
        (!body.p_genre || project.genre.toLowerCase() === body.p_genre.toLowerCase()) &&
        (!body.p_tool || project.tools?.includes(body.p_tool)) &&
        [project.name, project.description, project.developer_name].some(value => value?.toLowerCase().includes(query)));
      matches.sort((a, b) =>
        (body.p_sort === 'name' ? a.name.toLowerCase().localeCompare(b.name.toLowerCase(), 'en') : 0) ||
        (body.p_sort === 'activity' ? (b.last_activity_date ?? '').localeCompare(a.last_activity_date ?? '') : 0) ||
        b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
      const offset = matches.findIndex(project => project.id === body.p_cursor) + 1;
      const cursorMissing = Boolean(body.p_cursor && !offset);
      return send(200, {
        cursor_missing: cursorMissing,
        total: matches.length, genres: [...new Set(eligible.map(project => project.genre).filter(Boolean))].sort(),
        projects: (cursorMissing ? [] : matches.slice(offset, offset + 25)).map(project => ({
          ...project, followers: project.followers ?? 0, tools: project.tools ?? [],
        })),
      });
    }
    if (url.pathname === "/__test/revoke") { sessions.clear(); return send(200, {}); }
    // Keep the JWT valid for the REST simulation while Auth refuses the session.
    if (url.pathname === "/__test/reject-auth") { rejectAuth = true; return send(200, {}); }
    if (url.pathname === "/__test/expire-next-login") { expireNextLogin = true; return send(200, {}); }
    if (url.pathname === '/__test/expire-connection' && request.method === 'POST') {
      const row = connections.get(body.id);
      if (!row) return send(404, {});
      row.metadata.expires_at = new Date(0).toISOString();
      return send(200, {});
    }
    if (url.pathname === "/auth/v1/token") {
      if (url.searchParams.get("grant_type") === "pkce") {
        const challenge = typeof body.code_verifier === "string" && createHash("sha256").update(body.code_verifier).digest("base64url");
        if (!signupChallenge || body.auth_code !== "simulation-signup-code-000001" || challenge !== signupChallenge) {
          return send(400, { error_code: "bad_code_verifier", msg: "Simulation: invalid code or verifier" });
        }
        signupChallenge = undefined;
        return send(200, { ...session("a@example.test"), redirect_type: "signup" });
      }
      if (url.searchParams.get("grant_type") === "refresh_token") {
        const previous = sessions.get(body.refresh_token);
        return previous ? send(200, session(previous.email)) : send(400, { error_code: "refresh_token_not_found", msg: "Simulation: expired session" });
      }
      if (!accounts.has(body.email) || body.password !== "simulation-password") return send(400, { error_code: "invalid_credentials", msg: "Invalid login credentials" });
      const expiresIn = expireNextLogin ? -10 : 3600;
      expireNextLogin = false;
      return send(200, session(body.email, expiresIn));
    }
    if (url.pathname === "/auth/v1/user") {
      if (authFailure === 'network') return request.socket.destroy();
      if (authFailure === 'service') return send(503, { msg: 'Simulation: auth unavailable' });
      return current && !rejectAuth && authFailure !== 'invalid'
        ? send(200, current) : send(401, { error_code: "bad_jwt", msg: "Simulation: invalid session" });
    }
    if (url.pathname === "/auth/v1/signup") {
      if (url.searchParams.get("redirect_to") !== "http://127.0.0.1:3100/auth/confirm" || body.code_challenge_method !== "s256" || !body.code_challenge) {
        return send(400, { error_code: "validation_failed", msg: "Simulation: expected callback and PKCE challenge" });
      }
      signupChallenge = body.code_challenge;
      return send(200, { ...user("a@example.test"), email: body.email, identities: [] });
    }
    if (url.pathname === "/auth/v1/logout") {
      if (current) for (const [key, value] of sessions) if (value.id === current.id) sessions.delete(key);
      return send(204, null);
    }
    if (url.pathname === "/auth/v1/verify") return body.type === "email" && body.token_hash === "simulation-token-valid-000000"
      ? send(200, session("a@example.test"))
      : send(403, { error_code: "otp_expired", msg: "Simulation: invalid verification link" });
    if (url.pathname === "/rest/v1/rpc/create_project") {
      if (!current) return send(401, { code: "42501", message: "Not authenticated" });
      if (body.p_visibility === "public" && body.p_consent_version !== "development-overview-v1") return send(422, { code: "PT422" });
      if (failNext) { failNext = false; return send(503, { code: "SIMULATION_UNAVAILABLE", message: "Simulation database unavailable" }); }
      const existing = [...projects.values()].find(item => item.owner_id === current.id && item.request_id === body.p_request_id);
      if (existing) {
        if (["name", "description", "genre", "status", "visibility"].some(key => existing[key] !== body[`p_${key}`])) return send(409, { code: "PT409", message: "Conflict" });
        return send(200, existing);
      }
      if ([...projects.values()].filter(item => item.owner_id === current.id).length >= 5) return send(429, { code: "PT429", message: "Rate limited" });
      const created = { id: randomUUID(), owner_id: current.id, request_id: body.p_request_id, name: body.p_name, description: body.p_description, genre: body.p_genre, status: body.p_status, visibility: body.p_visibility, created_at: new Date().toISOString() };
      projects.set(created.id, created);
      if (body.p_visibility === "public") overviewConsents.add(created.id);
      return send(200, created);
    }
    if (url.pathname === '/rest/v1/rpc/create_demo_project') {
      if (request.headers.apikey !== 'sb_secret_' + 'simulation') return send(403, { code: '42501' });
      const project = { id: randomUUID(), owner_id: body.p_actor, request_id: body.p_request, name: 'DevTrace 데모',
        description: '', genre: '', status: 'planning', visibility: 'private', is_demo: true, game_url: null, created_at: new Date().toISOString() };
      projects.set(project.id, project);
      return send(200, project);
    }
    if (url.pathname === '/rest/v1/rpc/simulate_demo_event') {
      if (request.headers.apikey !== 'sb_secret_' + 'simulation') return send(403, { code: '42501' });
      const project = projects.get(body.p_project);
      if (!project?.is_demo || project.owner_id !== body.p_actor) return send(404, { code: 'PT404' });
      const row = { id: body.p_event, project_id: project.id, kind: body.p_kind, source: 'simulation', occurred_at: new Date().toISOString() };
      demoEvents.set(row.id, row);
      return send(200, row);
    }
    if (url.pathname === '/rest/v1/rpc/demo_activity_calendar') {
      const project = projects.get(body.p_project_id);
      if (!project?.is_demo || (current?.id !== project.owner_id && !(project.visibility === 'public' && overviewConsents.has(project.id)))) return send(200, null);
      const observed = new Set([...demoEvents.values()].filter(row => row.project_id === project.id).map(row => koreanDay.format(new Date(row.occurred_at))));
      const today = Date.now();
      return send(200, Array.from({ length: 30 }, (_, day) => {
        const date = koreanDay.format(today - (29 - day) * 86400000);
        return { date, active: observed.has(date) };
      }));
    }
    if (url.pathname === "/rest/v1/rpc/set_project_publication") {
      const project = projects.get(body.p_project_id);
      if (!current || project?.owner_id !== current.id) return send(404, { code: "PT404" });
      if (body.p_visibility === "public" && body.p_consent_version !== "development-overview-v1") return send(422, { code: "PT422" });
      project.visibility = body.p_visibility;
      if (project.visibility === "public") overviewConsents.add(project.id);
      else overviewConsents.delete(project.id);
      return send(204, null);
    }
    if (url.pathname === "/rest/v1/rpc/public_development_overview") {
      const project = projects.get(body.p_project_id);
      const sample = dashboards.has(project?.id);
      const today = Date.parse('2026-12-08T00:00:00Z');
      const calendar = Array.from({ length: 30 }, (_, day) => ({ date: new Date(today - (29 - day) * 86400000).toISOString().slice(0, 10), active: sample && day % 2 === 0 }));
      return send(200, project?.visibility === "public" && overviewConsents.has(project.id)
        ? { last_activity_date: sample ? calendar[28].date : null, activity_days: sample ? 15 : 0, calendar,
          tools: sample ? [{ tool: 'unity', status: 'recently_seen' }, { tool: 'codex', status: 'not_recently_seen' }] : [],
          ai_activity: sample ? [{ tool: 'codex', observed_count: 4 }] : 'not_observed', patterns: {
          version: 1, starts_at: '2026-12-06T00:00:00Z', ends_at: '2026-12-07T00:00:00Z',
          total_changes: 25, identifiable_changes: 20, identifiable_percent: 80,
          delayed_events: 2, clock_excluded_events: 1,
          rules: { rapid_edits: 'observed', edit_concentration: 'not_observed', rapid_play: 'insufficient_data', content_revisits: 'insufficient_data' },
        } }
        : null);
    }
    if (url.pathname === '/rest/v1/rpc/development_activity') {
      const project = projects.get(body.p_project_id);
      if (project?.owner_id !== current?.id) return send(200, []);
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', dateStyle: 'short' });
      return send(200, dashboards.has(project?.id) ? [{ day: day.format(new Date()), total: 2 }] : []);
    }
    if (url.pathname === '/rest/v1/rpc/read_community') {
      if (body.p_devlog) communityReads++;
      const project = projects.get(body.p_project);
      if (project?.visibility !== 'public') return send(200, null);
      const sample = dashboards.has(project.id);
      if (body.p_devlog && !(sample && body.p_devlog === '44444444-4444-4444-8444-444444444444')
        && !longDevlogs.get(project.id)?.some(log => log.id === body.p_devlog && log.visibility === 'public')) return send(200, null);
      const feedback = sample && !body.p_devlog && current?.id === project.owner_id;
      const comment = sample && body.p_devlog === '44444444-4444-4444-8444-444444444444';
      const sampleMessages = feedback || comment ? [{
        id: '55555555-5555-4555-8555-555555555555', body: feedback ? '비공개 피드백 예시' : '별빛 표식이 길을 찾는 데 도움이 됐어요.',
        created_at: '2026-12-07T08:00:00Z', canEdit: false, canRemove: Boolean(comment && current?.id === project.owner_id),
      }] : [];
      const stored = communityMessages.filter(row => row.project === project.id && row.devlog === body.p_devlog &&
        (row.devlog || current?.id === row.author || current?.id === project.owner_id));
      return send(200, { signedIn: Boolean(current), following: following.has(`${project.id}:${current?.id}`), messages: [
        ...sampleMessages, ...stored.map(row => ({ id: row.id, body: row.body, created_at: row.created_at,
          canEdit: Boolean(row.devlog && current?.id === row.author), canRemove: Boolean(row.devlog && (current?.id === row.author || current?.id === project.owner_id)) })),
      ] });
    }
    if (url.pathname === '/rest/v1/rpc/change_community') {
      const project = projects.get(body.p_project);
      if (!current || project?.visibility !== 'public') return send(404, { code: 'P0002' });
      if (body.p_devlog && !(dashboards.has(project.id) && body.p_devlog === '44444444-4444-4444-8444-444444444444')
        && !longDevlogs.get(project.id)?.some(log => log.id === body.p_devlog && log.visibility === 'public')) return send(404, { code: 'P0002' });
      const key = `${project.id}:${current.id}`;
      if (body.p_action === 'follow') following.add(key);
      else if (body.p_action === 'unfollow') following.delete(key);
      else if (body.p_action === 'comment' || body.p_action === 'feedback') communityMessages.push({
        id: randomUUID(), project: project.id, devlog: body.p_devlog, author: current.id, body: body.p_body, created_at: new Date().toISOString(),
      });
      else if (body.p_action === 'edit' || body.p_action === 'remove') {
        const index = communityMessages.findIndex(row => row.project === project.id && row.devlog === body.p_devlog
          && row.id === body.p_message && (row.author === current.id || body.p_action === 'remove' && project.owner_id === current.id));
        if (index < 0) return send(404, { code: 'P0002' });
        if (body.p_action === 'edit') communityMessages[index].body = body.p_body;
        else communityMessages.splice(index, 1);
      }
      else return send(400, { code: '22023' });
      return send(200, null);
    }
    if (url.pathname === '/rest/v1/rpc/home_board_posts') {
      return send(200, [...boardPosts].flatMap(([projectId, items]) => {
        const project = projects.get(projectId);
        if (project?.visibility !== 'public' || !overviewConsents.has(projectId)) return [];
        return items.filter(post => post.kind !== 'announcement').map(post => ({
          id: post.id, project_id: projectId, project_name: project.name, is_demo: project.is_demo,
          kind: post.kind, title: post.title, created_at: post.created_at, comment_count: boardComments.get(post.id)?.length ?? 0,
        }));
      }).sort((a,b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id)).slice(0,3));
    }
    if (url.pathname === '/rest/v1/rpc/read_project_board') {
      const { p_project, p_post, p_kind, p_before, p_before_id } = body;
      const project = projects.get(p_project);
      const isOwner = Boolean(current && current.id === project?.owner_id);
      const isPublic = project?.visibility === 'public' && overviewConsents.has(p_project);
      if (!isPublic && !isOwner) return send(200, null);
      const posts = boardPosts.get(p_project) ?? [];
      const state = { post: null, items: [], next: null, isOwner, isPublic, canComment: Boolean(current) };
      if (p_post) {
        const post = posts.find(row => row.id === p_post);
        const items = (boardComments.get(p_post) ?? []).map(row => ({ id: row.id, body: row.body, created_at: row.created_at,
          canEdit: current?.id === row.author, canRemove: current?.id === row.author || isOwner }));
        return send(200, post ? { ...state, post, items } : null);
      }
      const rows = posts.filter(row => (!p_kind || row.kind === p_kind) && (!p_before || row.created_at < p_before ||
        row.created_at === p_before && row.id < p_before_id)).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
      const items = rows.slice(0, 10).map(({ id, kind, title, closed, created_at }) => ({ id, kind, title, closed, created_at }));
      const next = rows.length > 10 ? { id: items[9].id, created_at: items[9].created_at } : null;
      return send(200, { ...state, items, next });
    }
    if (url.pathname === '/rest/v1/rpc/change_project_board' && body.p_action === 'create_comment') {
      const project = projects.get(body.p_project);
      const post = boardPosts.get(body.p_project)?.find(row => row.id === body.p_post);
      if (!current || project?.visibility !== 'public' || !overviewConsents.has(project.id) || !post || post.closed)
        return send(404, { code: 'P0002' });
      const comments = boardComments.get(post.id) ?? [];
      const id = randomUUID();
      comments.push({ id, body: body.p_body, author: current.id, created_at: new Date().toISOString() });
      boardComments.set(post.id, comments);
      return send(200, id);
    }
    if (url.pathname === '/rest/v1/rpc/change_project_board' && body.p_action === 'create_post') {
      const { p_project, p_kind, p_title, p_body } = body;
      if (!current || projects.get(p_project)?.owner_id !== current.id) return send(404, { code: 'P0002' });
      const posts = boardPosts.get(p_project) ?? [];
      const id = randomUUID();
      posts.push({ id, kind: p_kind, title: p_title, body: p_body, closed: false, created_at: new Date(Date.now() + posts.length).toISOString() });
      boardPosts.set(p_project, posts);
      return send(200, id);
    }
    if (url.pathname === '/rest/v1/devlogs') {
      const project = projects.get(url.searchParams.get('project_id')?.slice(3));
      if (!dashboards.has(project?.id) && !longDevlogs.has(project?.id)) return send(200, []);
      const published = { id: '44444444-4444-4444-8444-444444444444', title: '첫 번째 행성의 배달 경로', body: '길을 놓치기 쉬운 구간에 별빛 표식을 추가했습니다.', visibility: 'public', author_kind: 'developer', published_at: '2026-12-07T08:00:00Z' };
      const draft = { ...published, id: '66666666-6666-4666-8666-666666666666', title: '보호된 비공개 초안', visibility: 'private', author_kind: 'ai_summary', published_at: null };
      const rows = longDevlogs.get(project.id) ?? [{ ...draft, created_at: '2026-12-07T09:00:00Z' }, { ...published, created_at: published.published_at }];
      const filters = url.searchParams;
      const column = filters.get('order')?.split('.')[0] ?? 'created_at';
      const dateFilter = filters.get('published_at');
      const anchor = filters.get('or')?.match(/^\(\w+\.lt\.([^,]+),and\(\w+\.eq\.[^,]+,id\.lt\.([^)]+)\)\)$/);
      return send(200, rows.filter(log =>
        (current?.id === project.owner_id || project.visibility === 'public' && log.visibility === 'public' && Date.parse(log.published_at) <= Date.now())
        && (!filters.has('visibility') || filters.get('visibility') === `eq.${log.visibility}`)
        && (!dateFilter || (dateFilter.startsWith('lte.') ? Date.parse(log.published_at) <= Date.parse(dateFilter.slice(4))
          : Date.parse(log.published_at) > Date.parse(dateFilter.slice(3))))
        && (!anchor || log[column] < anchor[1] || log[column] === anchor[1] && log.id < anchor[2]))
        .sort((a, b) => b[column].localeCompare(a[column]) || b.id.localeCompare(a.id))
        .slice(0, Number(filters.get('limit') ?? 50)));
    }
    if (url.pathname === '/rest/v1/project_connections') {
      const projectId = url.searchParams.get('project_id')?.slice(3);
      if (projects.get(projectId)?.owner_id !== current?.id) return send(200, []);
      const rows = [...connections.values()].filter(row => row.projectId === projectId && !row.metadata.revoked_at);
      return send(200, url.searchParams.get('tool') ? [] : rows.map(row => ({ tool: row.metadata.tool })));
    }
    if (url.pathname === '/rest/v1/demo_events') {
      const project = projects.get(url.searchParams.get('project_id')?.slice(3));
      return send(200, project?.is_demo && current?.id === project.owner_id
        ? [...demoEvents.values()].filter(row => row.project_id === project.id) : []);
    }
    if (url.pathname === '/rest/v1/development_events') {
      const project = projects.get(url.searchParams.get('project_id')?.slice(3));
      if (!dashboards.has(project?.id) || current?.id !== project.owner_id) return send(200, []);
      return send(200, ['script.changed', 'play.entered'].map((kind, index) => ({
        id: `77777777-7777-4777-8777-77777777777${index}`, kind, source: 'system_auto',
        occurred_at: '2026-12-07T08:00:00Z', received_at: '2026-12-07T08:00:00Z',
      })));
    }
    if (url.pathname === "/rest/v1/rpc/manage_unity_connections") {
      if (request.headers.apikey !== 'sb_secret_' + 'simulation') return send(403, { code: '42501' });
      const { p_actor_id, p_project_id, p_operation, p_connection_id, p_request_id, p_token_hash } = body;
      if (projects.get(p_project_id)?.owner_id !== p_actor_id) return send(404, { code: 'PT404' });
      const rows = [...connections.values()].filter(row => row.projectId === p_project_id);
      if (p_operation === 'list') return send(200, rows.map(row => row.metadata));
      const previous = rows.find(row => row.metadata.id === p_connection_id);
      if (p_operation !== 'issue' && !previous) return send(404, { code: 'PT404' });
      const now = new Date();
      if (p_operation === 'revoke') {
        previous.metadata.revoked_at ??= now.toISOString();
        return send(200, {});
      }
      if (!/^[a-f0-9]{64}$/.test(p_token_hash)) return send(400, { code: 'PT400' });
      if (previous?.metadata.revoked_at || connections.has(p_request_id)) return send(409, { code: 'PT409' });
      if (previous) previous.metadata.revoked_at = now.toISOString();
      const metadata = { id: p_request_id, tool: 'unity', created_at: now.toISOString(), expires_at: new Date(+now + 90 * 86400000).toISOString(), revoked_at: null };
      connections.set(p_request_id, { projectId: p_project_id, metadata, hash: p_token_hash });
      return send(200, metadata);
    }
    if (url.pathname === '/rest/v1/rpc/ingest_unity_batch') {
      if (request.headers.apikey !== 'sb_secret_' + 'simulation') return send(403, { code: '42501' });
      const connection = [...connections.values()].find(row => row.hash === body.p_token_hash);
      if (!connection || connection.metadata.revoked_at || Date.parse(connection.metadata.expires_at) <= Date.now()) return send(401, { code: 'PT401' });
      const prior = events.get(connection.metadata.id) ?? new Map();
      const next = new Map(prior);
      const accepted = new Set(), duplicates = new Set();
      for (const event of body.p_events) {
        if (next.has(event.event_id)) {
          if (next.get(event.event_id) !== JSON.stringify(event)) return send(200, { conflict: true });
          if (!accepted.has(event.event_id)) duplicates.add(event.event_id);
        } else {
          next.set(event.event_id, JSON.stringify(event));
          accepted.add(event.event_id);
        }
      }
      events.set(connection.metadata.id, next);
      return send(200, { accepted: [...accepted], duplicates: [...duplicates] });
    }
    if (url.pathname === '/rest/v1/rpc/my_project_summaries') {
      if (!current) return send(401, { code: '42501' });
      return send(200, [...projects.values()].filter(project => body.p_ids.includes(project.id) && project.owner_id === current.id)
        .map(project => ({ id: project.id, last_activity_at: project.last_activity_at ?? null,
          devlogs: project.devlogs ?? 0, followers: project.followers ?? 0, tools: project.tools ?? [] })));
    }
    if (url.pathname === "/rest/v1/projects" && ["GET", "HEAD"].includes(request.method)) {
      if (url.searchParams.has('owner_id')) {
        if (myProjectsDelay) await new Promise(resolve => setTimeout(resolve, myProjectsDelay));
        if (myProjectsFailure) return send(500, { code: 'SIMULATION_UNAVAILABLE' });
      }
      let rows = [...projects.values()].filter(item => item.visibility === "public" || item.owner_id === current?.id);
      if (url.searchParams.get('is_demo') === 'eq.true') rows = rows.filter(item => item.is_demo);
      for (const key of ["id", "owner_id", "visibility", "cover_path"]) {
        const filter = url.searchParams.get(key);
        if (filter?.startsWith("eq.")) rows = rows.filter(item => item[key] === filter.slice(3));
        if (filter?.startsWith("lt.")) rows = rows.filter(item => item[key] < filter.slice(3));
        if (filter?.startsWith("in.(")) rows = rows.filter(item => filter.slice(4,-1).split(',').includes(item[key]));
      }
      rows.sort((a, b) => b.id.localeCompare(a.id));
      if (request.method === 'HEAD') {
        response.writeHead(200, { 'Content-Range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0' });
        return response.end();
      }
      rows = rows.slice(0, Number(url.searchParams.get("limit") ?? 50));
      if (request.headers.accept?.includes("application/vnd.pgrst.object+json")) {
        return rows.length === 1 ? send(200, rows[0]) : send(406, { code: "PGRST116", details: "The result contains 0 rows", message: "Not found" });
      }
      return send(200, rows);
    }
    if (url.pathname === '/rest/v1/projects' && request.method === 'PATCH') {
      const row = projects.get(url.searchParams.get('id')?.slice(3));
      if (!current || row?.owner_id !== current.id) return send(200, []);
      row.game_url = body.game_url;
      return send(200, [{ id: row.id }]);
    }
    return send(404, { message: "Unimplemented simulation endpoint" });
  } catch {
    send(400, { message: "Invalid simulation request" });
  }
}).listen(54329, "127.0.0.1", () => console.log("Supabase protocol SIMULATION listening on loopback:54329"));
