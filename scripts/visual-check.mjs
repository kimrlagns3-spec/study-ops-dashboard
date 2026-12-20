// 스카이지 운영 대시보드 시각·동작 검증 스크립트
// 1) 로컬 D1 마이그레이션 적용 → wrangler dev (Worker + Static Assets + D1) 기동
// 2) 실제 브라우저(headless chrome)로 데스크톱(1280x800)·모바일(390x844) 스크린샷 저장
// 3) 탭 이동·필터·출결 변경·청소 체크·민원 접수·템플릿 토글·연동 테스트·웹훅 호출을 실제로 눌러 확인
// 4) 끝나면 서버를 반드시 정리
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const NODE_BIN = process.env.NODE_BIN_DIR ?? "/workspace/.tools/node/bin";
const ENV = { ...process.env, PATH: `${NODE_BIN}:${process.env.PATH}` };
const PORT = 8791;
const BASE = `http://127.0.0.1:${PORT}`;
const DOWNLOADS = "/workspace/downloads";
const SANDBOX = resolve(ROOT, "../.sandbox");
const STATE = resolve(SANDBOX, `studycafe-state-${Date.now()}`);
const SHOTS = resolve(SANDBOX, "studycafe-shots");
const CHROME =
  process.env.CHROME_PATH ??
  "/workspace/.cache/puppeteer/chrome-headless-shell/linux-158.0.8127.88/chrome-headless-shell-linux64/chrome-headless-shell";
const CHROME_LIBS = "/workspace/.tools/chromelibs";
const PUPPETEER_PKG = "/workspace/.tools/browser/package.json";

const require = createRequire(PUPPETEER_PKG);
const puppeteer = require("puppeteer");
process.env.LD_LIBRARY_PATH = `${CHROME_LIBS}:${process.env.LD_LIBRARY_PATH ?? ""}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...args) => console.log("[visual]", ...args);

async function waitFor(check, label, timeoutMs = 45000) {
  const end = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch (err) {
      lastErr = err;
    }
    await sleep(350);
  }
  throw new Error(`timeout: ${label}${lastErr ? ` (${lastErr.message})` : ""}`);
}

async function api(path, { method = "GET", body, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* noop */
  }
  return { status: res.status, json };
}

mkdirSync(DOWNLOADS, { recursive: true });
mkdirSync(SHOTS, { recursive: true });
mkdirSync(STATE, { recursive: true });

// ── 1) D1 마이그레이션 (로컬 SQLite) ─────────────────────────────
const mig = spawnSync(
  resolve(ROOT, "node_modules/.bin/wrangler"),
  ["d1", "migrations", "apply", "DB", "--local", "--persist-to", STATE],
  { cwd: ROOT, env: ENV, encoding: "utf8" },
);
if (mig.status !== 0) {
  console.error(mig.stdout, mig.stderr);
  throw new Error("wrangler d1 migrations apply failed");
}
log("migration applied:", mig.stdout.trim().split("\n").slice(-3).join(" | "));

// ── 2) wrangler dev 기동 ─────────────────────────────────────────
const server = spawn(
  resolve(ROOT, "node_modules/.bin/wrangler"),
  ["dev", "--local", "--ip", "127.0.0.1", "--port", String(PORT), "--persist-to", STATE],
  { cwd: ROOT, env: { ...ENV, WRANGLER_SEND_METRICS: "false" }, stdio: ["ignore", "pipe", "pipe"] },
);
let serverLog = "";
server.stdout.on("data", (d) => {
  serverLog += String(d);
  if (/Ready on|error/i.test(String(d))) log("wrangler:", String(d).trim().slice(0, 200));
});
server.stderr.on("data", (d) => {
  serverLog += String(d);
});
server.on("exit", (code) => {
  if (code && code !== 0) log("wrangler exited with code", code);
});

let browser;
const problems = [];
const report = { at: new Date().toISOString(), screenshots: {}, checks: {}, api: {}, problems };

try {
  await waitFor(async () => (await fetch(`${BASE}/api/health`)).ok, "wrangler dev up", 90000);
  const health = (await api("/api/health")).json;
  log("health:", JSON.stringify(health));
  report.checks.health = health;
  if (health.storage !== "d1") throw new Error(`expected D1 storage, got ${health.storage}`);

  const seedOverview = (await api("/api/overview")).json;
  report.api.seedKpi = seedOverview.kpi;
  if (seedOverview.kpi.staffPresent !== 6 || seedOverview.kpi.openComplaints !== 2) {
    throw new Error("unexpected seed overview");
  }

  browser = await puppeteer.launch({
    headless: "shell",
    executablePath: CHROME,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--font-render-hinting=none",
      "--force-color-profile=srgb",
      "--hide-scrollbars",
      "--lang=ko-KR",
    ],
  });

  async function openPage({ width, height, mobile, scale }) {
    const page = await browser.newPage();
    const errors = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("requestfailed", (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ""}`));
    await page.setViewport({
      width,
      height,
      deviceScaleFactor: scale ?? (mobile ? 1 : 1),
      isMobile: Boolean(mobile),
      hasTouch: Boolean(mobile),
    });
    await page.goto(BASE + "/", { waitUntil: "networkidle2", timeout: 45000 });
    await page.waitForSelector(".kpi-card", { timeout: 20000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await sleep(500);
    return { page, errors };
  }

  async function inspect(page) {
    return page.evaluate(() => {
      const text = document.body.innerText;
      return {
        title: document.title,
        width: innerWidth,
        overflow: document.documentElement.scrollWidth - innerWidth,
        badText: /\b(null|undefined|NaN)\b/.test(text),
        kpiText: document.querySelector(".kpi-card")?.innerText.replace(/\s+/g, " ").slice(0, 240),
        tickerText: document.querySelector(".ticker-inner")?.innerText.replace(/\s+/g, " ").slice(0, 200),
        statusText: document.querySelector(".status-card")?.innerText.replace(/\s+/g, " ").slice(0, 220),
        storeCardCount: document.querySelectorAll(".store-card").length,
        timelineCount: document.querySelectorAll(".timeline-item").length,
        tabCount: document.querySelectorAll(".tab-btn").length,
        font: getComputedStyle(document.body).fontFamily,
      };
    });
  }

  async function shot(page, path, fullPage = false) {
    await sleep(250);
    await page.screenshot({ path, fullPage });
  }

  async function clickByText(page, selector, text) {
    const clicked = await page.evaluate(
      (sel, needle) => {
        const el = [...document.querySelectorAll(sel)].find((n) => n.textContent?.includes(needle));
        if (!el) return false;
        el.click();
        return true;
      },
      selector,
      text,
    );
    if (!clicked) throw new Error(`clickByText failed: ${selector} / ${text}`);
  }

  // ── 3) 데스크톱 1280x800 (초기 시드 상태) ──────────────────────
  const desktop = await openPage({ width: 1280, height: 800, mobile: false });
  const dInfo = await inspect(desktop.page);
  log("desktop initial:", JSON.stringify(dInfo));
  report.checks.desktopInitial = dInfo;
  if (dInfo.overflow > 0) problems.push(`desktop horizontal overflow ${dInfo.overflow}px`);
  if (dInfo.badText) problems.push("desktop has null/undefined/NaN text");
  await shot(desktop.page, `${DOWNLOADS}/studycafe-dashboard-desktop.png`);
  report.screenshots.desktop = `${DOWNLOADS}/studycafe-dashboard-desktop.png`;
  await shot(desktop.page, `${SHOTS}/desktop-full.png`, true);

  // ── 4) 모바일 390x844 (초기 시드 상태) ─────────────────────────
  const mobile = await openPage({ width: 390, height: 844, mobile: true });
  const mInfo = await inspect(mobile.page);
  log("mobile initial:", JSON.stringify(mInfo));
  report.checks.mobileInitial = mInfo;
  if (mInfo.overflow > 0) problems.push(`mobile horizontal overflow ${mInfo.overflow}px`);
  if (mInfo.badText) problems.push("mobile has null/undefined/NaN text");
  await shot(mobile.page, `${DOWNLOADS}/studycafe-dashboard-mobile.png`);
  report.screenshots.mobile = `${DOWNLOADS}/studycafe-dashboard-mobile.png`;
  await shot(mobile.page, `${SHOTS}/mobile-full.png`, true);
  // QA 용 2x 해상도 캡처 (390x844 뷰포트, 실제 파일은 390x844 @1x)
  await mobile.page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await sleep(300);
  await shot(mobile.page, `${SHOTS}/mobile@2x.png`);
  await mobile.page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await sleep(200);

  // 모바일 탭 전환 확인
  await clickByText(mobile.page, ".tab-btn", "출퇴근·청소 관리");
  await mobile.page.waitForSelector(".att-store", { timeout: 8000 });
  await mobile.page.evaluate(() => document.getElementById("tabs")?.scrollIntoView({ block: "start" }));
  await sleep(400);
  const mobileAtt = await inspect(mobile.page);
  report.checks.mobileAttendance = { overflow: mobileAtt.overflow, badText: mobileAtt.badText };
  if (mobileAtt.overflow > 0) problems.push(`mobile attendance overflow ${mobileAtt.overflow}px`);
  await shot(mobile.page, `${SHOTS}/mobile-attendance.png`);
  await clickByText(mobile.page, ".tab-btn", "민원·카톡 자동화");
  await mobile.page.waitForSelector(".complaint-card", { timeout: 8000 });
  await mobile.page.evaluate(() => document.getElementById("tabs")?.scrollIntoView({ block: "start" }));
  await sleep(400);
  const mobileComplaints = await inspect(mobile.page);
  report.checks.mobileComplaints = { overflow: mobileComplaints.overflow, badText: mobileComplaints.badText };
  if (mobileComplaints.overflow > 0) problems.push(`mobile complaints overflow ${mobileComplaints.overflow}px`);
  await shot(mobile.page, `${SHOTS}/mobile-complaints.png`);

  // ── 5) 데스크톱 인터랙션 검증 ──────────────────────────────────
  const page = desktop.page;

  // 5-1) 타임라인 필터 필
  await clickByText(page, ".seg-pills button", "민원·카톡");
  await sleep(300);
  const tlFiltered = await page.evaluate(() => document.querySelectorAll(".timeline-item").length);
  await clickByText(page, ".seg-pills button", "전체");
  await sleep(200);
  report.checks.timelineFilterKinds = tlFiltered;
  if (tlFiltered < 1) problems.push("timeline filter returned 0 items");

  // 5-2) 주의매장 토글
  await clickByText(page, ".seg-toggle button", "주의매장");
  await sleep(300);
  const alertCards = await page.evaluate(() => document.querySelectorAll(".store-card").length);
  report.checks.alertStoreCards = alertCards;
  if (alertCards !== 2) problems.push(`expected 2 alert store cards, got ${alertCards}`);
  await clickByText(page, ".seg-toggle button", "전체");
  await sleep(200);

  // 5-3) 매장 카드 클릭 → 선택 필터
  await page.click('.store-card[data-store-id="3"]');
  await page.waitForSelector(".scope-note", { timeout: 6000 });
  await sleep(900); // smooth scroll
  const filteredDetail = await page.evaluate(() => document.querySelectorAll(".store-detail").length);
  report.checks.storeFilterDetailCount = filteredDetail;
  if (filteredDetail !== 1) problems.push(`store filter expected 1 detail card, got ${filteredDetail}`);
  await shot(page, `${SHOTS}/desktop-store-filter.png`);
  await page.click(".filter-chip");
  await sleep(400);
  const clearedDetail = await page.evaluate(() => document.querySelectorAll(".store-detail").length);
  if (clearedDetail !== 4) problems.push(`clear filter expected 4 detail cards, got ${clearedDetail}`);

  // 5-4) 탭 1: 연동 설정 패널 + 연결 테스트(데모)
  await page.evaluate(() => document.getElementById("tabs")?.scrollIntoView({ block: "start" }));
  await clickByText(page, ".tab-actions button", "연동 설정");
  await page.waitForSelector(".integration-panel", { timeout: 6000 });
  await sleep(300);
  await shot(page, `${SHOTS}/desktop-integration-panel.png`);
  await page.evaluate(() => {
    const first = document.querySelector(".int-store .btn-primary");
    first?.click();
  });
  await page.waitForSelector(".test-result", { timeout: 8000 });
  const testText = await page.evaluate(() => document.querySelector(".test-result")?.innerText ?? "");
  report.checks.integrationDemoTest = testText;
  if (!testText.includes("데모 시뮬레이터")) problems.push(`integration demo test unexpected: ${testText}`);
  await shot(page, `${SHOTS}/desktop-integration-test.png`);
  await shot(page, `${SHOTS}/desktop-stores-tab.png`);

  // 5-5) 데모 동기화
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll(".tab-actions .btn-primary")].find((b) => b.textContent?.includes("데모 동기화"));
    btn?.click();
  });
  await waitFor(async () => (await api("/api/overview")).json.kpi.revenueToday > 1_480_000, "kiosk simulate");

  // 5-6) 탭 2: 출퇴근·청소
  await clickByText(page, ".tab-btn", "출퇴근·청소 관리");
  await page.waitForSelector(".att-store", { timeout: 8000 });
  await sleep(250);
  await shot(page, `${SHOTS}/desktop-attendance.png`);
  // 결근(한복순) → 출근
  await page.click('[data-attendance-id="6"] .status-btn.present');
  await waitFor(async () => {
    const ov = (await api("/api/overview")).json;
    return ov.kpi.staffAbsent === 0 && ov.kpi.staffPresent === 7;
  }, "attendance update");
  await page.waitForFunction(
    () => document.querySelector('[data-attendance-id="6"] .status-badge')?.textContent?.trim() === "출근",
    { timeout: 8000 },
  );
  // 공부인 첨단점 청소 체크리스트: 화장실·분리수거 체크 → 완료
  await page.evaluate(() => {
    const checks = document.querySelectorAll('.att-store[data-store-id="3"] .area-check');
    checks[2]?.click();
  });
  await sleep(500);
  await page.evaluate(() => {
    const checks = document.querySelectorAll('.att-store[data-store-id="3"] .area-check');
    checks[3]?.click();
  });
  await waitFor(async () => (await api("/api/overview")).json.kpi.cleaningDone === 4, "cleaning done");
  await page.waitForFunction(
    () => document.querySelector('.att-store[data-store-id="3"] .att-store-badges .pill')?.textContent?.includes("완료"),
    { timeout: 8000 },
  );
  await shot(page, `${SHOTS}/desktop-attendance-updated.png`);

  // 5-7) 탭 3: 민원·카톡 자동화
  await clickByText(page, ".tab-btn", "민원·카톡 자동화");
  await page.waitForSelector(".complaint-card", { timeout: 8000 });
  await sleep(250);
  await shot(page, `${SHOTS}/desktop-complaints.png`);

  await clickByText(page, ".tab-actions button", "테스트 민원 접수");
  await page.waitForSelector(".complaint-form", { timeout: 5000 });
  await page.focus(".complaint-form input[placeholder='예: 시험준비생']");
  await page.keyboard.type("QA테스터");
  await page.focus(".complaint-form input[placeholder='예: 에어컨이 너무 추워요']");
  await page.keyboard.type("에어컨이 너무 추워요");
  await page.click(".complaint-form button[type='submit']");
  await page.waitForFunction(() => document.body.innerText.includes("QA테스터"), { timeout: 10000 });
  const afterComplaint = (await api("/api/overview")).json;
  report.checks.afterComplaint = { total: afterComplaint.complaints.length, auto: afterComplaint.kpi.autoRepliesToday };
  if (!afterComplaint.complaints.some((c) => c.nickname === "QA테스터" && c.status === "auto_replied")) {
    problems.push("test complaint was not auto-replied");
  }
  await sleep(300);
  await shot(page, `${SHOTS}/desktop-complaints-after.png`);

  // 템플릿 토글 OFF → ON
  await page.click('.tpl-card[data-template-id="2"] .switch');
  await waitFor(async () => (await api("/api/overview")).json.templates.find((t) => t.id === 2)?.enabled === false, "template off");
  await sleep(300);
  await page.click('.tpl-card[data-template-id="2"] .switch');
  await waitFor(async () => (await api("/api/overview")).json.templates.find((t) => t.id === 2)?.enabled === true, "template on");
  await sleep(200);

  // 민원 즉시 답장 발송 (미처리 민원 하나)
  const openBefore = (await api("/api/overview")).json.kpi.openComplaints;
  const replyClicked = await page.evaluate(() => {
    const card = [...document.querySelectorAll(".complaint-card")].find((c) => c.className.includes("status-received"));
    const btn = card?.querySelector(".btn-soft");
    btn?.click();
    return Boolean(btn);
  });
  if (!replyClicked) problems.push("no received complaint card to reply");
  await waitFor(async () => (await api("/api/overview")).json.kpi.openComplaints < openBefore, "manual reply");
  await sleep(300);

  // 5-8) 헤더 설정 아이콘 → 연동 설정 열림
  await page.evaluate(() => window.scrollTo({ top: 0 }));
  await sleep(200);
  await page.click('.header-right button[aria-label="연동 설정"]');
  await page.waitForSelector(".integration-panel", { timeout: 5000 });
  await sleep(600);
  await shot(page, `${SHOTS}/desktop-header-settings.png`);

  // 5-9) 헤더 알림 팝오버
  await page.evaluate(() => window.scrollTo({ top: 0 }));
  await page.click('.header-right button[aria-label^="알림"]');
  await sleep(300);
  const alertItems = await page.evaluate(() => document.querySelectorAll(".alert-item").length);
  report.checks.headerAlertItems = alertItems;
  await shot(page, `${SHOTS}/desktop-alerts-popover.png`);
  await page.click('.header-right button[aria-label^="알림"]');
  await sleep(150);

  // 5-10) 헤더 검색
  await page.click('.header-right button[aria-label="검색"]');
  await page.waitForSelector(".search-box input", { timeout: 4000 });
  await page.focus(".search-box input");
  await page.keyboard.type("미르");
  await sleep(300);
  const searchHits = await page.evaluate(() => document.querySelectorAll(".search-item").length);
  report.checks.searchHits = searchHits;
  if (searchHits < 1) problems.push("search returned no results for 미르");
  await shot(page, `${SHOTS}/desktop-search.png`);
  await page.click('.header-right button[aria-label="검색"]');

  // 5-11) 실제 웹훅 엔드포인트 (HTTP)
  const kioskHook = await api("/api/webhooks/kiosk", {
    method: "POST",
    body: { store_code: "bihuming-cheomdan", occupied_seats: 60, total_seats: 84, revenue_today: 455000 },
  });
  report.api.kioskWebhook = { status: kioskHook.status, body: kioskHook.json };
  if (kioskHook.status !== 201 || kioskHook.json.occupancy_rate !== 71) problems.push("kiosk webhook failed");

  const kakaoHook = await api("/api/webhooks/kakao", {
    method: "POST",
    body: { store_code: "myeongjak-imdong", nickname: "웹훅테스터", message: "와이파이가 자꾸 끊겨요" },
  });
  report.api.kakaoWebhook = { status: kakaoHook.status, autoReply: kakaoHook.json?.auto_reply };
  if (kakaoHook.status !== 201 || !kakaoHook.json.auto_reply?.sent) problems.push("kakao webhook failed");

  // 웹훅 결과가 화면에 반영되는지 새로고침 후 확인
  await page.goto(BASE + "/", { waitUntil: "networkidle2" });
  await page.waitForSelector(".kpi-card", { timeout: 15000 });
  await sleep(500);
  const finalOverview = (await api("/api/overview")).json;
  report.api.finalKpi = finalOverview.kpi;
  report.checks.finalOverview = {
    staffPresent: finalOverview.kpi.staffPresent,
    staffAbsent: finalOverview.kpi.staffAbsent,
    cleaningDone: finalOverview.kpi.cleaningDone,
    complaints: finalOverview.complaints.length,
    autoReplies: finalOverview.kpi.autoRepliesToday,
    storage: finalOverview.storage,
  };
  await shot(page, `${SHOTS}/desktop-final-full.png`, true);

  // 5-12) 새로고침 후 상태 확인
  const kpiAfterReload = await inspect(page);
  report.checks.desktopAfterReload = { overflow: kpiAfterReload.overflow, kpiText: kpiAfterReload.kpiText };
  if (kpiAfterReload.overflow > 0) problems.push(`desktop after reload overflow ${kpiAfterReload.overflow}px`);

  // ── 6) 콘솔 에러 수집 ──────────────────────────────────────────
  for (const [name, errs] of [
    ["desktop", desktop.errors],
    ["mobile", mobile.errors],
  ]) {
    if (errs.length > 0) problems.push(`${name}: ${errs.join(" | ")}`);
  }
  await desktop.page.close();
  await mobile.page.close();

  report.problems = problems;
  log("checks:", JSON.stringify(report.checks));
  log("api:", JSON.stringify(report.api));
  log("problems:", problems.length > 0 ? problems : "none");
  if (problems.length > 0) process.exitCode = 1;
} catch (err) {
  console.error("[visual] FAILED:", err);
  console.error("[visual] server log tail:", serverLog.slice(-1200));
  report.problems = [...problems, String(err?.stack ?? err)];
  process.exitCode = 1;
} finally {
  writeFileSync(resolve(SANDBOX, "studycafe-visual-report.json"), JSON.stringify(report, null, 2));
  if (browser) await browser.close().catch(() => {});
  server.kill("SIGTERM");
  await sleep(1200);
  if (server.exitCode === null) server.kill("SIGKILL");
  try {
    rmSync(STATE, { recursive: true, force: true });
  } catch {
    /* noop */
  }
  log("server stopped, state cleaned");
}

