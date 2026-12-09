import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";

// All Supabase responses are simulated. These tests do not certify database RLS.
const origin = "http://127.0.0.1:3100";
const backend = "http://127.0.0.1:54329";
const projectInput = () => ({ request_id: randomUUID(), name: "시뮬레이션 게임", description: "게임 소개", genre: "퍼즐", status: "planning", visibility: "private" });

async function login(page: Page) {
  await page.goto("/auth/login");
  await page.getByLabel("이메일", { exact: true }).fill("a@example.test");
  await page.getByLabel("비밀번호", { exact: true }).fill("simulation-password");
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page).toHaveURL("/projects");
}

async function apiLogin(request: APIRequestContext, email = "a@example.test") {
  const response = await request.post("/api/auth/login", { headers: { Origin: origin }, data: { email, password: "simulation-password" } });
  expect(response.ok()).toBe(true);
}

test.beforeEach(async ({ request }) => {
  expect((await request.post(`${backend}/__test/reset`)).ok()).toBe(true);
});

test("home and login page follow the current session", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "로그인", exact: true })).toBeVisible();
  await login(page);
  await page.getByRole("link", { name: "DevTrace", exact: true }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: "로그인", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "내 프로젝트", exact: true })).toBeVisible();
  await page.goto("/auth/login");
  await expect(page).toHaveURL("/projects");
  await page.getByRole("button", { name: "로그아웃", exact: true }).click();
  await expect(page).toHaveURL("/auth/login");
  await page.getByRole("link", { name: "DevTrace", exact: true }).click();
  await expect(page.getByRole("link", { name: "로그인", exact: true })).toBeVisible();
});

test("simulated login, project registration, list, detail and logout", async ({ page }, testInfo) => {
  await login(page);
  await expect(page.getByRole("heading", { name: "내 프로젝트", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "프로젝트 등록", exact: true }).click();
  await expect(page).toHaveURL("/projects/new");
  await page.getByLabel("프로젝트 이름", { exact: true }).fill("나의 테스트 게임");
  await page.getByLabel("소개", { exact: true }).fill("시뮬레이션 기반 웹 기능 검증");
  await page.getByLabel("장르", { exact: true }).fill("퍼즐");
  await page.getByRole("button", { name: "프로젝트 등록", exact: true }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "나의 테스트 게임", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const screenshot = testInfo.outputPath("project-detail-simulation.png");
  await page.screenshot({ path: screenshot, fullPage: true });
  await testInfo.attach("project-detail-simulation", { path: screenshot, contentType: "image/png" });
  await page.goto("/projects");
  await expect(page.getByRole("link", { name: "나의 테스트 게임", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "로그아웃", exact: true }).click();
  await expect(page).toHaveURL(/\/auth\/login/);
  await page.goto("/projects");
  await expect(page).toHaveURL(/\/auth\/login/);
});

test("authentication errors are visible and failed project creation preserves input", async ({ page, request }) => {
  await page.goto("/auth/login");
  await page.getByLabel("이메일", { exact: true }).fill("a@example.test");
  await page.getByLabel("비밀번호", { exact: true }).fill("incorrect-password");
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("이메일·비밀번호");
  await expect(page.getByLabel("이메일", { exact: true })).toHaveValue("a@example.test");
  await login(page);
  await page.goto("/projects/new");
  await page.getByLabel("프로젝트 이름", { exact: true }).fill("재시도할 게임");
  await request.post(`${backend}/__test/fail-next`);
  await page.getByRole("button", { name: "프로젝트 등록", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("등록하지 못했습니다.");
  await expect(page.getByLabel("프로젝트 이름", { exact: true })).toHaveValue("재시도할 게임");
  await page.getByRole("button", { name: "프로젝트 등록", exact: true }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
});

test("signup confirmation and invalid confirmation link do not authenticate", async ({ page }) => {
  await page.goto("/auth/signup");
  await page.getByLabel("이메일", { exact: true }).fill("new@example.test");
  await page.getByLabel("비밀번호", { exact: true }).fill("simulation-password");
  await page.getByLabel("비밀번호 확인", { exact: true }).fill("simulation-password");
  await page.getByRole("button", { name: "회원가입", exact: true }).click();
  await expect(page.getByRole("status")).toBeVisible();
  await page.goto("/projects");
  await expect(page).toHaveURL(/\/auth\/login/);
  await page.goto("/auth/confirm?token_hash=invalid&type=signup&next=https://example.test");
  expect(new URL(page.url()).origin).toBe(origin);
  await page.goto("/projects");
  await expect(page).toHaveURL(/\/auth\/login/);
});

test("revoked simulated session cannot open a protected page", async ({ page, request }) => {
  await login(page);
  await request.post(`${backend}/__test/revoke`);
  await page.goto("/projects/new");
  await expect(page).toHaveURL(/\/auth\/login/);
});

test("successful simulated email confirmation creates a protected session", async ({ page }) => {
  const response = await page.goto("/auth/confirm?token_hash=simulation-token-valid-000000&type=email&next=https://example.test");
  await expect(page).toHaveURL(`${origin}/projects`);
  await expect(page.getByRole("heading", { name: "내 프로젝트", exact: true })).toBeVisible();
  expect(response?.headers()["cache-control"]).toContain("no-store");
});

test("PKCE signup confirmation exchanges the code using the signup browser cookie", async ({ page, request }) => {
  const callback = "/auth/confirm?code=simulation-signup-code-000001&next=https://example.test";
  await page.goto("/auth/signup");
  await page.getByLabel("이메일", { exact: true }).fill("a@example.test");
  await page.getByLabel("비밀번호", { exact: true }).fill("simulation-password");
  await page.getByLabel("비밀번호 확인", { exact: true }).fill("simulation-password");
  await page.getByRole("button", { name: "회원가입", exact: true }).click();
  await expect(page.getByRole("status")).toBeVisible();

  const foreign = await request.get(callback, { maxRedirects: 0 });
  expect(foreign.status()).toBe(303);
  expect(foreign.headers().location).toBe(`${origin}/auth/login?confirmation=failed`);
  await page.goto(callback);
  await expect(page).toHaveURL(`${origin}/projects`);
  await expect(page.getByRole("heading", { name: "내 프로젝트", exact: true })).toBeVisible();
  await expect(page.getByText("등록한 프로젝트가 없습니다.")).toBeVisible();
  const mixed = await request.get(`${callback}&token_hash=simulation-token-valid-000000&type=email`, { maxRedirects: 0 });
  expect(mixed.headers().location).toBe(`${origin}/auth/login?confirmation=failed`);
});

test("home refreshes an expired simulated access token and rotates cookies", async ({ request, page, context }) => {
  await request.post(`${backend}/__test/expire-next-login`);
  await apiLogin(context.request);
  const before = (await context.cookies()).filter(cookie => cookie.name.startsWith("sb-"));
  expect(before.length).toBeGreaterThan(0);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "로그인", exact: true })).toHaveCount(0);
  const after = (await context.cookies()).filter(cookie => cookie.name.startsWith("sb-"));
  expect(after.length).toBeGreaterThan(0);
  // Compare only a boolean so assertion output never contains session cookies.
  expect(JSON.stringify(before.map(cookie => cookie.value)) !== JSON.stringify(after.map(cookie => cookie.value))).toBe(true);
  await page.getByRole("link", { name: "내 프로젝트", exact: true }).click();
  await expect(page.getByRole("heading", { name: "내 프로젝트", exact: true })).toBeVisible();
});

test("Auth-rejected session cannot read private data through still-valid simulated REST JWT", async ({ request }) => {
  await apiLogin(request);
  const created = await request.post("/api/v1/projects", { headers: { Origin: origin }, data: projectInput() });
  expect(created.ok()).toBe(true);
  const id = (await created.json()).project.id;
  await request.post(`${backend}/__test/reject-auth`);
  const detail = await request.get(`/api/v1/projects/${id}`);
  expect(detail.status()).toBe(401);
  expect(detail.headers()["cache-control"]).toContain("no-store");
  const list = await request.get("/api/v1/projects");
  expect(list.status()).toBe(401);
  expect(list.headers()["cache-control"]).toContain("no-store");
  const board = await request.get(`/api/v1/projects/${id}/board`);
  expect(board.status()).toBe(401);
  expect(board.headers()["cache-control"]).toContain("no-store");
});

test("API rejects CSRF, unsupported media, oversized bodies and anonymous creation", async ({ request }) => {
  expect((await request.post("/api/auth/login", { headers: { Origin: "https://attacker.example" }, data: { email: "a@example.test", password: "simulation-password" } })).status()).toBe(403);
  expect((await request.post("/api/auth/login", { data: { email: "a@example.test", password: "simulation-password" } })).status()).toBe(403);
  expect((await request.post("/api/auth/login", { headers: { Origin: origin, "Content-Type": "text/plain" }, data: "invalid" })).status()).toBe(415);
  expect((await request.post("/api/auth/login", { headers: { Origin: origin }, data: { email: "a".repeat(33 * 1024), password: "x" } })).status()).toBe(413);
  expect((await request.post("/api/v1/projects", { headers: { Origin: origin }, data: projectInput() })).status()).toBe(401);
  expect((await request.get("/api/v1/projects?scope=mine")).status()).toBe(401);
});

test("streamed body limit is enforced without Content-Length", async () => {
  const status = await new Promise<number | undefined>((resolve, reject) => {
    const req = httpRequest(`${origin}/api/auth/login`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json", "Transfer-Encoding": "chunked" } }, res => {
      res.resume(); resolve(res.statusCode);
    });
    req.on("error", reject);
    req.write('{"email":"');
    req.write("a".repeat(33 * 1024));
    req.end('","password":"x"}');
  });
  expect(status).toBe(413);
});

test("API rejects owner injection and validates inputs before simulated RPC", async ({ request }) => {
  await apiLogin(request);
  for (const data of [
    { ...projectInput(), owner_id: "22222222-2222-4222-8222-222222222222" },
    { ...projectInput(), name: " " },
    { ...projectInput(), status: "invalid" },
    { ...projectInput(), request_id: "invalid" },
    { ...projectInput(), description: "a".repeat(5001) },
  ]) expect((await request.post("/api/v1/projects", { headers: { Origin: origin }, data })).status()).toBe(400);
  const invalidId = await request.get("/api/v1/projects/not-a-uuid");
  expect([400, 404]).toContain(invalidId.status());
});

test("simulated RPC retry keeps one project, detects conflict and forwards rate limit", async ({ request }) => {
  await apiLogin(request);
  const data = projectInput();
  const first = await request.post("/api/v1/projects", { headers: { Origin: origin }, data });
  expect(first.ok()).toBe(true);
  const second = await request.post("/api/v1/projects", { headers: { Origin: origin }, data });
  expect(second.ok()).toBe(true);
  expect((await first.json()).project.id).toBe((await second.json()).project.id);
  expect((await request.post("/api/v1/projects", { headers: { Origin: origin }, data: { ...data, name: "다른 내용" } })).status()).toBe(409);
  for (let index = 0; index < 4; index++) expect((await request.post("/api/v1/projects", { headers: { Origin: origin }, data: projectInput() })).ok()).toBe(true);
  expect((await request.post("/api/v1/projects", { headers: { Origin: origin }, data: projectInput() })).status()).toBe(429);
});

test("private details remain unavailable to another simulated account", async ({ request }) => {
  await apiLogin(request);
  const created = await request.post("/api/v1/projects", { headers: { Origin: origin }, data: projectInput() });
  expect(created.ok()).toBe(true);
  const id = (await created.json()).project.id;
  await request.post("/api/auth/logout", { headers: { Origin: origin }, data: {} });
  await apiLogin(request, "b@example.test");
  expect((await request.get(`/api/v1/projects/${id}`)).status()).toBe(404);
  const mine = await request.get("/api/v1/projects?scope=mine");
  expect(mine.ok()).toBe(true);
  expect(mine.headers()["cache-control"]).toContain("no-store");
  expect((await mine.json()).projects).toEqual([]);
});
