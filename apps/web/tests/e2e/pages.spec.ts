import { test, expect } from "@playwright/test";

test.beforeEach(async ({ request }) => {
  await request.post("http://127.0.0.1:54329/__test/reset");
});

test("home renders without console errors or horizontal overflow", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", error => errors.push(error.message));

  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("DevTrace — 개발 과정이 이야기가 되는 곳");
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/게임이 만들어지는 과정,\s*그 자체를 기록하다\./);
  const status = page.getByRole("region", { name: "개발 활동 타임라인" });
  await expect(status).toBeVisible();
  await expect(status).toContainText("예시 기록");
  await expect(status.getByRole("listitem")).toHaveCount(4);
  await page.evaluate(() => document.fonts.ready);

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const element of [page.getByRole("heading", { level: 1 }), status]) {
    const box = await element.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  const screenshot = testInfo.outputPath("home.png");
  await page.screenshot({ path: screenshot, fullPage: true });
  await testInfo.attach("home", { path: screenshot, contentType: "image/png" });
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "본문으로 건너뛰기" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#home-content")).toBeFocused();
  expect(errors, "browser console and uncaught errors").toEqual([]);
});

test("unknown route renders 404 and browser back returns home", async ({ page }, testInfo) => {
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto("/");
  const response = await page.goto("/e2e-missing-page");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "404", exact: true })).toBeVisible();
  const screenshot = testInfo.outputPath("not-found.png");
  await page.screenshot({ path: screenshot, fullPage: true });
  await testInfo.attach("not-found", { path: screenshot, contentType: "image/png" });
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("region", { name: "개발 활동 타임라인" })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("home links open login and signup forms", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "로그인", exact: true }).click();
  await expect(page).toHaveURL("/auth/login");
  await expect(page.getByLabel("이메일", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "회원가입", exact: true }).click();
  await expect(page).toHaveURL("/auth/signup");
  await expect(page.getByRole("button", { name: "회원가입", exact: true })).toBeVisible();
});

test("public discovery exposes each filter by its field label", async ({ page }) => {
  await page.goto("/explore");
  await expect(page.getByRole("heading", { name: "프로젝트 탐색", exact: true })).toBeVisible();
  await expect(page.getByLabel("프로젝트 검색", { exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "장르 필터", exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "연동 도구", exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "데모 포함", exact: true })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
