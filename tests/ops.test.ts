import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "vitest";
import { handleApi, type ApiContext } from "../worker/api";
import { D1OpsRepository, MemoryOpsRepository, type OpsRepository } from "../worker/repository";
import { ensureReady, buildOverview, setAttendanceStatus, updateCleaning, createComplaint, updateTemplate } from "../worker/service";
import { D1Shim } from "./d1-shim";

const NOW = new Date("2026-12-21T06:45:00+09:00"); // 2026-12-21 06:45 KST

interface CallOptions {
  method?: string;
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
  now?: Date;
  storage?: "d1" | "memory";
}

async function call(repo: OpsRepository, opts: CallOptions): Promise<{ status: number; body: any }> {
  const method = opts.method ?? "GET";
  const now = opts.now ?? NOW;
  const init: RequestInit = { method, headers: { ...(opts.headers ?? {}) } };
  if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    (init.headers as Record<string, string>)["content-type"] = "application/json";
  }
  const ctx: ApiContext = {
    now: () => now,
    storage: opts.storage ?? "memory",
    origin: "http://127.0.0.1:8787",
  };
  const res = await handleApi(new Request(`http://127.0.0.1:8787${opts.path}`, init), repo, ctx);
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

describe("인메모리 저장소 + 서비스 (시드·KPI·타임라인)", () => {
  it("시드 데이터로 오버뷰 KPI 가 계산된다", async () => {
    const repo = new MemoryOpsRepository();
    const res = await call(repo, { path: "/api/overview" });
    assert.equal(res.status, 200);
    const ov = res.body;

    assert.equal(ov.today, "2026-12-21");
    assert.equal(ov.storage, "memory");
    assert.deepEqual(
      ov.stores.map((s: any) => s.store.shortName),
      ["비허밍 첨단점", "미르 금호점", "공부인 첨단점", "명작 임동점"],
    );

    assert.equal(ov.kpi.storeCount, 4);
    assert.equal(ov.kpi.staffPresent, 6);
    assert.equal(ov.kpi.staffScheduled, 7);
    assert.equal(ov.kpi.staffAbsent, 1);
    assert.equal(ov.kpi.cleaningDone, 3);
    assert.equal(ov.kpi.cleaningTotal, 4);
    assert.equal(ov.kpi.cleaningRate, 75);
    assert.equal(ov.kpi.occupiedSeats, 194);
    assert.equal(ov.kpi.totalSeats, 316);
    assert.equal(ov.kpi.occupancyRate, 61);
    assert.equal(ov.kpi.openComplaints, 2);
    assert.equal(ov.kpi.autoRepliesToday, 4);
    assert.equal(ov.kpi.manualRepliesToday, 1);
    assert.equal(ov.kpi.revenueToday, 1_480_000);
    assert.equal(ov.kpi.alertStoreCount, 2);

    const gongbuin = ov.stores.find((s: any) => s.store.code === "gongbuin-cheomdan");
    assert.equal(gongbuin.alert, true);
    assert.equal(gongbuin.cleaner.status, "absent");
    assert.equal(gongbuin.cleaning.status, "in_progress");
    assert.equal(gongbuin.openComplaints, 1);
    assert.ok(gongbuin.alertReasons.some((r: string) => r.includes("결근")));
    assert.ok(gongbuin.alertReasons.some((r: string) => r.includes("청소")));

    const myeongjak = ov.stores.find((s: any) => s.store.code === "myeongjak-imdong");
    assert.equal(myeongjak.alert, false);
    assert.equal(myeongjak.cleaner.status, "off");
    assert.equal(myeongjak.staffScheduled, 1);
    assert.equal(myeongjak.staffPresent, 1);

    // 타임라인은 최신순 정렬
    assert.ok(ov.timeline.length >= 20);
    for (let i = 1; i < ov.timeline.length; i += 1) {
      assert.ok(ov.timeline[i - 1].at >= ov.timeline[i].at, "timeline must be sorted desc");
    }
    const kinds = new Set(ov.timeline.map((e: any) => e.kind));
    for (const k of ["kiosk", "attendance", "cleaning", "complaint", "kakao"]) assert.ok(kinds.has(k), `missing ${k}`);
    assert.equal(ov.templates.length, 5);
    assert.equal(ov.templates.filter((t: any) => t.enabled).length, 4);
    assert.equal(ov.messages.length, 5);
    assert.equal(ov.settings.kioskWebhookPath, "/api/webhooks/kiosk");
    assert.equal(ov.settings.kakaoWebhookPath, "/api/webhooks/kakao");
  });

  it("출결 변경 시 출근 시각이 기록되고 결근이 해소된다", async () => {
    const repo = new MemoryOpsRepository();
    await ensureReady(repo, NOW);
    const changedAt = new Date("2026-12-21T07:05:00+09:00");

    const absentToPresent = await call(repo, { method: "PATCH", path: "/api/attendance/6", body: { status: "present" }, now: changedAt });
    assert.equal(absentToPresent.status, 200);
    assert.equal(absentToPresent.body.attendance.status, "present");
    assert.equal(absentToPresent.body.attendance.checkInAt, changedAt.toISOString());
    assert.equal(absentToPresent.body.attendance.note, null);
    assert.equal(absentToPresent.body.overview.kpi.staffPresent, 7);
    assert.equal(absentToPresent.body.overview.kpi.staffAbsent, 0);
    assert.ok(
      absentToPresent.body.overview.timeline.some((e: any) => e.id === "att-6-in" && e.title.includes("한복순 출근")),
    );

    const late = await call(repo, { method: "PATCH", path: "/api/attendance/1", body: { status: "late" }, now: changedAt });
    assert.equal(late.body.attendance.status, "late");
    assert.equal(late.body.attendance.note, "지각 출근");
    assert.equal(late.body.overview.kpi.staffLate, 1);
    assert.equal(late.body.overview.kpi.staffPresent, 7);

    const absent = await call(repo, { method: "PATCH", path: "/api/attendance/6", body: { status: "absent" }, now: changedAt });
    assert.equal(absent.body.attendance.checkInAt, null);
    assert.equal(absent.body.attendance.note, "대체 인력 확인 필요");
    assert.equal(absent.body.overview.kpi.staffAbsent, 1);

    const invalid = await call(repo, { method: "PATCH", path: "/api/attendance/6", body: { status: "vacation" } });
    assert.equal(invalid.status, 400);
    const missing = await call(repo, { method: "PATCH", path: "/api/attendance/999", body: { status: "present" } });
    assert.equal(missing.status, 404);
  });

  it("청소 구역 체크가 모두 켜지면 완료, 하나라도 꺼지면 진행중으로 돌아간다", async () => {
    const repo = new MemoryOpsRepository();
    await ensureReady(repo, NOW);
    const at = new Date("2026-12-21T07:10:00+09:00");

    const done = await call(repo, {
      method: "PATCH",
      path: "/api/cleaning/3",
      body: { areas: { restroom: true, recycling: true } },
      now: at,
    });
    assert.equal(done.status, 200);
    assert.equal(done.body.cleaning.status, "done");
    assert.equal(done.body.cleaning.completedAt, at.toISOString());
    assert.equal(done.body.overview.kpi.cleaningDone, 4);
    assert.equal(done.body.overview.kpi.cleaningRate, 100);

    const revert = await call(repo, {
      method: "PATCH",
      path: "/api/cleaning/3",
      body: { areas: { recycling: false } },
      now: at,
    });
    assert.equal(revert.body.cleaning.status, "in_progress");
    assert.equal(revert.body.cleaning.completedAt, null);
    assert.equal(revert.body.overview.kpi.cleaningDone, 3);

    const reset = await call(repo, { method: "PATCH", path: "/api/cleaning/3", body: { status: "pending" }, now: at });
    assert.equal(reset.body.cleaning.status, "pending");
    assert.deepEqual(reset.body.cleaning.areas, { reading: false, lounge: false, restroom: false, recycling: false });

    const forced = await call(repo, { method: "PATCH", path: "/api/cleaning/3", body: { status: "done" }, now: at });
    assert.equal(forced.body.cleaning.status, "done");
    assert.deepEqual(forced.body.cleaning.areas, { reading: true, lounge: true, restroom: true, recycling: true });
  });

  it("민원 접수 시 키워드에 맞는 자동 답장을 보내고 발송 로그를 남긴다", async () => {
    const repo = new MemoryOpsRepository();
    await ensureReady(repo, NOW);
    const at = new Date("2026-12-21T07:20:00+09:00");

    const matched = await call(repo, {
      method: "POST",
      path: "/api/complaints",
      body: { store_id: 1, nickname: "테스터", message: "에어컨이 너무 추워요" },
      now: at,
    });
    assert.equal(matched.status, 201);
    assert.equal(matched.body.auto_reply.sent, true);
    assert.equal(matched.body.auto_reply.templateId, 1);
    assert.ok(matched.body.auto_reply.text.includes("테스터"));
    assert.equal(matched.body.complaint.status, "auto_replied");
    assert.equal(matched.body.complaint.category, "hvac");
    assert.equal(matched.body.overview.kpi.autoRepliesToday, 5);
    assert.equal(matched.body.overview.kpi.openComplaints, 2);

    const unmatched = await call(repo, {
      method: "POST",
      path: "/api/complaints",
      body: { store_id: 2, nickname: "질문러", message: "사물함 열쇠를 어디에 두나요?" },
      now: at,
    });
    assert.equal(unmatched.status, 201);
    assert.equal(unmatched.body.auto_reply.sent, false);
    assert.equal(unmatched.body.complaint.status, "received");
    assert.equal(unmatched.body.overview.kpi.openComplaints, 3);

    const reply = await call(repo, { method: "POST", path: `/api/complaints/${unmatched.body.complaint.id}/reply`, body: {}, now: at });
    assert.equal(reply.status, 200);
    assert.equal(reply.body.message.kind, "manual");
    assert.equal(reply.body.complaint.status, "auto_replied");
    assert.equal(reply.body.overview.kpi.manualRepliesToday, 2);
    assert.equal(reply.body.overview.kpi.openComplaints, 2);

    const resolved = await call(repo, { method: "POST", path: `/api/complaints/${unmatched.body.complaint.id}/resolve`, body: {}, now: at });
    assert.equal(resolved.body.complaint.status, "resolved");

    const bad = await call(repo, { method: "POST", path: "/api/complaints", body: { store_id: 1, nickname: "x", message: "   " } });
    assert.equal(bad.status, 400);
  });

  it("템플릿을 OFF로 바꾸면 자동 답장이 중단되고, 템플릿 문구를 수정할 수 있다", async () => {
    const repo = new MemoryOpsRepository();
    await ensureReady(repo, NOW);

    const off = await call(repo, { method: "PATCH", path: "/api/templates/1", body: { enabled: false }, now: NOW });
    assert.equal(off.status, 200);
    assert.equal(off.body.template.enabled, false);

    const c1 = await call(repo, {
      method: "POST",
      path: "/api/complaints",
      body: { store_id: 1, nickname: "수신자", message: "너무 추워요" },
      now: new Date("2026-12-21T07:30:00+09:00"),
    });
    assert.equal(c1.body.auto_reply.sent, false);
    assert.equal(c1.body.complaint.status, "received");

    const edited = await call(repo, {
      method: "PATCH",
      path: "/api/templates/4",
      body: { template: "{store} {name}님, 와이파이 점검 중입니다.", keywords: ["와이파이", "wifi", "인터넷"] },
      now: NOW,
    });
    assert.equal(edited.body.template.template, "{store} {name}님, 와이파이 점검 중입니다.");
    assert.deepEqual(edited.body.template.keywords, ["와이파이", "wifi", "인터넷"]);

    const bad = await call(repo, { method: "PATCH", path: "/api/templates/4", body: { keywords: [] } });
    assert.equal(bad.status, 400);
  });

  it("키오스크 데모 동기화와 웹훅 수집이 좌석·매출을 갱신한다", async () => {
    const repo = new MemoryOpsRepository();
    await ensureReady(repo, NOW);
    const at = new Date("2026-12-21T07:40:00+09:00");

    const sim = await call(repo, { method: "POST", path: "/api/kiosk/simulate", body: {}, now: at });
    assert.equal(sim.status, 200);
    assert.equal(sim.body.snapshots.length, 4);
    assert.ok(sim.body.snapshots.every((s: any) => s.source === "demo" && s.capturedAt === at.toISOString()));
    assert.equal(sim.body.overview.stores[0].lastSyncAt, at.toISOString());
    assert.ok(sim.body.overview.kpi.revenueToday >= 1_480_000);

    const single = await call(repo, { method: "POST", path: "/api/kiosk/simulate", body: { store_id: 2 }, now: at });
    assert.equal(single.body.snapshots.length, 1);
    assert.equal(single.body.snapshots[0].storeId, 2);

    // API 키 미설정 상태에서는 인증 없이 수신
    const hook = await call(repo, {
      method: "POST",
      path: "/api/webhooks/kiosk",
      body: { store_code: "mireu-geumho", occupied_seats: 80, total_seats: 96, revenue_today: 650_000 },
      now: at,
    });
    assert.equal(hook.status, 201);
    assert.equal(hook.body.ok, true);
    assert.equal(hook.body.occupancy_rate, 83);
    assert.equal(hook.body.source, "webhook");

    const after = await call(repo, { path: "/api/overview", now: at });
    const mireu = after.body.stores.find((s: any) => s.store.code === "mireu-geumho");
    assert.equal(mireu.occupiedSeats, 80);
    assert.equal(mireu.occupancyRate, 83);
    assert.equal(mireu.revenueToday, 650_000);
    assert.equal(mireu.lastSyncSource, "webhook");

    const badStore = await call(repo, { method: "POST", path: "/api/webhooks/kiosk", body: { store_code: "nope", occupied_seats: 1 } });
    assert.equal(badStore.status, 404);
    const badSeats = await call(repo, {
      method: "POST",
      path: "/api/webhooks/kiosk",
      body: { store_code: "mireu-geumho", occupied_seats: 200, total_seats: 96 },
    });
    assert.equal(badSeats.status, 400);
  });

  it("연동 설정(API 키·토큰)과 매장 모드 변경, 연결 테스트가 동작한다", async () => {
    const repo = new MemoryOpsRepository();
    await ensureReady(repo, NOW);

    const settings = await call(repo, {
      method: "PATCH",
      path: "/api/settings",
      body: { kiosk_api_key: "kiosk-secret-9876", kakao_webhook_token: "kakao-token-abcd" },
      now: NOW,
    });
    assert.equal(settings.status, 200);
    assert.equal(settings.body.settings.hasKioskApiKey, true);
    assert.equal(settings.body.settings.kioskApiKeyHint, "••••9876");
    assert.equal(settings.body.settings.hasKakaoToken, true);

    const noKey = await call(repo, {
      method: "POST",
      path: "/api/webhooks/kiosk",
      body: { store_code: "mireu-geumho", occupied_seats: 50, total_seats: 96 },
      now: NOW,
    });
    assert.equal(noKey.status, 401);

    const withKey = await call(repo, {
      method: "POST",
      path: "/api/webhooks/kiosk",
      body: { store_code: "mireu-geumho", occupied_seats: 50, total_seats: 96 },
      headers: { "x-api-key": "kiosk-secret-9876" },
      now: NOW,
    });
    assert.equal(withKey.status, 201);

    const noToken = await call(repo, {
      method: "POST",
      path: "/api/webhooks/kakao",
      body: { store_code: "mireu-geumho", nickname: "위조", message: "환불해주세요" },
      now: NOW,
    });
    assert.equal(noToken.status, 401);

    const withToken = await call(repo, {
      method: "POST",
      path: "/api/webhooks/kakao",
      body: { store_code: "mireu-geumho", nickname: "정상", message: "결제가 두 번 됐어요" },
      headers: { "x-webhook-token": "kakao-token-abcd" },
      now: NOW,
    });
    assert.equal(withToken.status, 201);
    assert.equal(withToken.body.auto_reply.sent, true);
    assert.equal(withToken.body.auto_reply.template_id, 3);

    // 데모 모드 매장은 연결 테스트가 즉시 통과
    const demoTest = await call(repo, { method: "POST", path: "/api/integrations/kiosk/test", body: { store_id: 1 }, now: NOW });
    assert.equal(demoTest.status, 200);
    assert.equal(demoTest.body.result.ok, true);
    assert.equal(demoTest.body.result.mode, "demo");

    // 실제 웹훅 모드로 전환 + URL 저장 → 연결 테스트가 웹훅 경로로 테스트 핑을 보낸다
    const patched = await call(repo, {
      method: "PATCH",
      path: "/api/stores/1",
      body: { kiosk_mode: "webhook", webhook_url: "https://kiosk.example.test/hook" },
      now: NOW,
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.store.kioskMode, "webhook");

    const hookTest = await call(repo, { method: "POST", path: "/api/integrations/kiosk/test", body: { store_id: 1 }, now: NOW });
    assert.equal(hookTest.status, 200);
    assert.equal(hookTest.body.result.ok, true);
    assert.equal(hookTest.body.result.mode, "webhook");
    assert.ok(hookTest.body.result.message.includes("웹훅 수신 테스트 성공"));
    assert.ok(hookTest.body.result.endpoint.endsWith("/api/webhooks/kiosk"));

    const invalidUrl = await call(repo, { method: "PATCH", path: "/api/stores/1", body: { webhook_url: "not-a-url" } });
    assert.equal(invalidUrl.status, 400);

    // 키를 지우면 다시 인증 없이 수신
    const cleared = await call(repo, { method: "PATCH", path: "/api/settings", body: { kiosk_api_key: "" }, now: NOW });
    assert.equal(cleared.body.settings.hasKioskApiKey, false);
  });

  it("날이 바뀌면 직전 근무일 명단을 복사해 오늘 행을 만들고 청소는 미시작으로 시작한다", async () => {
    const repo = new MemoryOpsRepository();
    await ensureReady(repo, NOW);
    const nextDay = new Date("2026-12-22T07:00:00+09:00");
    await ensureReady(repo, nextDay);

    const ov = await buildOverview(repo, nextDay, "memory");
    assert.equal(ov.today, "2026-12-22");
    assert.equal(ov.kpi.staffScheduled, 0);
    assert.equal(ov.kpi.staffPresent, 0);
    assert.equal(ov.kpi.cleaningDone, 0);
    assert.equal(ov.kpi.cleaningTotal, 4);
    assert.equal(ov.kpi.openComplaints, 0);

    const staff = await repo.listAttendance("2026-12-22");
    assert.equal(staff.length, 8);
    assert.ok(staff.every((a) => a.status === "off"));
    const cleaning = await repo.listCleaning("2026-12-22");
    assert.equal(cleaning.length, 4);
    assert.ok(cleaning.every((c) => c.status === "pending"));

    // 이전 날 데이터는 그대로 남아 있다
    const prev = await repo.listAttendance("2026-12-21");
    assert.equal(prev.filter((a) => a.status === "present").length, 6);
  });

  it("직접 서비스 함수 호출도 동일하게 동작한다", async () => {
    const repo = new MemoryOpsRepository();
    await ensureReady(repo, NOW);
    const att = await setAttendanceStatus(repo, 6, "present", NOW);
    assert.equal(att.status, "present");
    const cleaning = await updateCleaning(repo, 3, { status: "done" }, NOW);
    assert.equal(cleaning.status, "done");
    const created = await createComplaint(repo, { store_id: 3, nickname: "직접", message: "인터넷이 끊겨요" }, NOW);
    assert.equal(created.autoReply.sent, true);
    assert.equal(created.autoReply.templateId, 4);
    const tpl = await updateTemplate(repo, 5, { enabled: true, title: "청결 안내" }, NOW);
    assert.equal(tpl.enabled, true);
  });
});

describe("D1 저장소 (node:sqlite shim 으로 실제 SQL·마이그레이션 검증)", () => {
  function setup(): { repo: D1OpsRepository; shim: D1Shim } {
    const shim = new D1Shim();
    const sql = readFileSync(resolve(process.cwd(), "migrations/0001_init.sql"), "utf8");
    shim.exec(sql);
    const repo = new D1OpsRepository(shim as unknown as D1Database);
    return { repo, shim };
  }

  it("마이그레이션 적용 후 첫 요청에 시드되고 오버뷰가 메모리 저장소와 같은 수치를 낸다", async () => {
    const { repo } = setup();
    const res = await call(repo, { path: "/api/overview", storage: "d1" });
    assert.equal(res.status, 200);
    const ov = res.body;
    assert.equal(ov.storage, "d1");
    assert.equal(ov.kpi.storeCount, 4);
    assert.equal(ov.kpi.staffPresent, 6);
    assert.equal(ov.kpi.staffScheduled, 7);
    assert.equal(ov.kpi.staffAbsent, 1);
    assert.equal(ov.kpi.cleaningRate, 75);
    assert.equal(ov.kpi.occupancyRate, 61);
    assert.equal(ov.kpi.openComplaints, 2);
    assert.equal(ov.kpi.autoRepliesToday, 4);
    assert.equal(ov.kpi.revenueToday, 1_480_000);
    assert.equal(ov.kpi.alertStoreCount, 2);
    assert.equal(ov.timeline.length >= 20, true);
    assert.equal(ov.templates.length, 5);
    assert.deepEqual(ov.templates[0].keywords, ["춥다", "추워", "덥다", "더워", "에어컨", "난방", "히터"]);

    // 두 번째 호출은 재시드하지 않는다
    const again = await call(repo, { path: "/api/overview", storage: "d1" });
    assert.equal(again.body.kpi.storeCount, 4);
    assert.equal(again.body.complaints.length, 6);
  });

  it("D1 에서 출퇴근·청소·민원·템플릿·웹훅·설정 변경이 왕복 저장된다", async () => {
    const { repo, shim } = setup();
    const first = await call(repo, { path: "/api/overview", storage: "d1" });
    assert.equal(first.status, 200);

    // 카카오 웹훅 → 자동답장
    const kakao = await call(repo, {
      method: "POST",
      path: "/api/webhooks/kakao",
      body: { store_code: "mireu-geumho", nickname: "테스터", message: "에어컨이 너무 추워요" },
      storage: "d1",
    });
    assert.equal(kakao.status, 201);
    assert.equal(kakao.body.auto_reply.sent, true);
    assert.equal(kakao.body.auto_reply.template_id, 1);

    // 출퇴근 변경
    const att = await call(repo, { method: "PATCH", path: "/api/attendance/6", body: { status: "present" }, storage: "d1" });
    assert.equal(att.status, 200);
    assert.equal(att.body.attendance.checkInAt, NOW.toISOString());
    assert.equal(att.body.overview.kpi.staffAbsent, 0);
    assert.equal(att.body.overview.kpi.staffPresent, 7);

    // 청소 체크리스트
    const clean = await call(repo, {
      method: "PATCH",
      path: "/api/cleaning/3",
      body: { areas: { restroom: true, recycling: true } },
      storage: "d1",
    });
    assert.equal(clean.body.cleaning.status, "done");
    assert.equal(clean.body.overview.kpi.cleaningRate, 100);

    // 템플릿 토글·문구 수정
    const tpl = await call(repo, {
      method: "PATCH",
      path: "/api/templates/1",
      body: { enabled: false, template: "수정된 안내: {name}님" },
      storage: "d1",
    });
    assert.equal(tpl.body.template.enabled, false);
    assert.equal(tpl.body.template.template, "수정된 안내: {name}님");

    // 연동 설정 + 인증
    const settings = await call(repo, {
      method: "PATCH",
      path: "/api/settings",
      body: { kiosk_api_key: "kiosk-secret-9876" },
      storage: "d1",
    });
    assert.equal(settings.body.settings.hasKioskApiKey, true);
    assert.equal(settings.body.settings.kioskApiKeyHint, "••••9876");

    const unauth = await call(repo, {
      method: "POST",
      path: "/api/webhooks/kiosk",
      body: { store_code: "mireu-geumho", occupied_seats: 80, total_seats: 96, revenue_today: 600_000 },
      storage: "d1",
    });
    assert.equal(unauth.status, 401);

    const auth = await call(repo, {
      method: "POST",
      path: "/api/webhooks/kiosk",
      body: { store_code: "mireu-geumho", occupied_seats: 80, total_seats: 96, revenue_today: 600_000 },
      headers: { "x-api-key": "kiosk-secret-9876" },
      storage: "d1",
    });
    assert.equal(auth.status, 201);
    assert.equal(auth.body.occupancy_rate, 83);
    assert.equal(auth.body.source, "webhook");

    // 매장 모드 전환 + 연결 테스트
    const store = await call(repo, {
      method: "PATCH",
      path: "/api/stores/2",
      body: { kiosk_mode: "webhook", webhook_url: "https://kiosk.example.test/hook" },
      storage: "d1",
    });
    assert.equal(store.body.store.kioskMode, "webhook");

    const test = await call(repo, { method: "POST", path: "/api/integrations/kiosk/test", body: { store_id: 2 }, storage: "d1" });
    assert.equal(test.status, 200);
    assert.equal(test.body.result.ok, true);
    assert.ok(test.body.result.message.includes("웹훅 수신 테스트 성공"));

    // 새 저장소 인스턴스(같은 DB)로 읽어 영속성 확인
    const repo2 = new D1OpsRepository(shim as unknown as D1Database);
    const finalOv = (await call(repo2, { path: "/api/overview", storage: "d1" })).body;
    const mireu = finalOv.stores.find((s: any) => s.store.code === "mireu-geumho");
    assert.equal(mireu.occupiedSeats, 80);
    assert.equal(mireu.occupancyRate, 83);
    assert.equal(mireu.revenueToday, 600_000);
    assert.equal(mireu.lastSyncSource, "webhook");
    assert.equal(finalOv.kpi.staffAbsent, 0);
    assert.equal(finalOv.kpi.staffPresent, 7);
    assert.equal(finalOv.kpi.cleaningRate, 100);
    assert.equal(finalOv.kpi.autoRepliesToday, 5);
    assert.equal(finalOv.complaints.length, 7);
    assert.equal(finalOv.templates[0].enabled, false);
    assert.equal(finalOv.settings.hasKioskApiKey, true);
    assert.equal(finalOv.settings.kioskApiKeyHint, "••••9876");

    // 템플릿 1이 OFF 이므로 같은 키워드에도 자동답장이 나가지 않는다
    const off = await call(repo2, {
      method: "POST",
      path: "/api/webhooks/kakao",
      body: { store_code: "mireu-geumho", nickname: "테스터2", message: "너무 추워요" },
      storage: "d1",
    });
    assert.equal(off.status, 201);
    assert.equal(off.body.auto_reply.sent, false);
    assert.equal(off.body.complaint.status, "received");
  });

  it("D1 에서도 잘못된 요청은 400/404 로 거절한다", async () => {
    const { repo } = setup();
    await call(repo, { path: "/api/overview", storage: "d1" });

    const badJson = await handleApi(
      new Request("http://127.0.0.1:8787/api/complaints", { method: "POST", body: "{not json", headers: { "content-type": "application/json" } }),
      repo,
      { now: () => NOW, storage: "d1", origin: "http://127.0.0.1:8787" },
    );
    assert.equal(badJson.status, 400);

    const badSeats = await call(repo, {
      method: "POST",
      path: "/api/webhooks/kiosk",
      body: { store_code: "mireu-geumho", occupied_seats: 200, total_seats: 96 },
      storage: "d1",
    });
    assert.equal(badSeats.status, 400);

    const unknownRoute = await call(repo, { path: "/api/does-not-exist", storage: "d1" });
    assert.equal(unknownRoute.status, 404);

    const wrongMethod = await call(repo, { method: "DELETE", path: "/api/overview", storage: "d1" });
    assert.equal(wrongMethod.status, 405);

    const health = await call(repo, { path: "/api/health", storage: "d1" });
    assert.equal(health.status, 200);
    assert.equal(health.body.storage, "d1");
    assert.equal(health.body.today, "2026-12-21");
  });
});
