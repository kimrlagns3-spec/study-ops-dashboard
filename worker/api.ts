// API 라우터: /api/* 요청을 서비스 계층으로 연결한다. (표준 Worker fetch handler + 소형 정규식 라우팅)
import type { OpsRepository } from "./repository";
import * as svc from "./service";
import { ApiError } from "./service";
import { kstDateKey } from "../shared/time";

export interface ApiContext {
  now: () => Date;
  storage: "d1" | "memory";
  origin: string;
  envDefaults?: svc.EnvDefaults;
}

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const WEBHOOK_CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, x-api-key, x-webhook-token",
};

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extraHeaders } });
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(400, "INVALID_JSON", "요청 본문이 올바른 JSON 이 아닙니다.");
  }
}

function methodNotAllowed(): Response {
  return json({ error: "METHOD_NOT_ALLOWED", message: "지원하지 않는 HTTP 메서드입니다." }, 405);
}

export async function handleApi(request: Request, repo: OpsRepository, ctx: ApiContext): Promise<Response> {
  const url = new URL(request.url);
  const rawPath = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  const now = ctx.now();

  const overview = () => svc.buildOverview(repo, now, ctx.storage);

  try {
    if (rawPath.startsWith("/api/webhooks/") && method === "OPTIONS") {
      return new Response(null, { status: 204, headers: WEBHOOK_CORS });
    }

    if (rawPath === "/api/health") {
      if (method !== "GET") return methodNotAllowed();
      return json({ ok: true, storage: ctx.storage, today: kstDateKey(now), time: now.toISOString() });
    }

    if (!rawPath.startsWith("/api/")) {
      return json({ error: "NOT_FOUND", message: "알 수 없는 경로입니다." }, 404);
    }

    await svc.ensureReady(repo, now, ctx.envDefaults);

    // ── 조회 ──
    if (rawPath === "/api/overview") {
      if (method !== "GET") return methodNotAllowed();
      return json(await overview());
    }

    // ── 웹훅 ──
    if (rawPath === "/api/webhooks/kiosk") {
      if (method !== "POST") return methodNotAllowed();
      const body = await readJson(request);
      const result = await svc.ingestKioskWebhook(repo, body, request.headers.get("x-api-key"), now);
      return json(
        {
          ok: true,
          snapshot_id: result.snapshot.id,
          store: { id: result.store.id, code: result.store.code, name: result.store.name, short_name: result.store.shortName },
          occupied_seats: result.snapshot.occupiedSeats,
          total_seats: result.snapshot.totalSeats,
          occupancy_rate: result.occupancyRate,
          captured_at: result.snapshot.capturedAt,
          source: result.snapshot.source,
        },
        201,
        WEBHOOK_CORS,
      );
    }

    if (rawPath === "/api/webhooks/kakao") {
      if (method !== "POST") return methodNotAllowed();
      const body = await readJson(request);
      const token = request.headers.get("x-webhook-token") ?? request.headers.get("x-kakao-token");
      const result = await svc.ingestKakaoWebhook(repo, body, token, now);
      return json(
        {
          ok: true,
          complaint_id: result.complaint.id,
          complaint: result.complaint,
          auto_reply: result.autoReply.sent
            ? { sent: true, text: result.autoReply.text, template_id: result.autoReply.templateId, template_title: result.autoReply.templateTitle, message_id: result.autoReply.messageId }
            : { sent: false },
        },
        201,
        WEBHOOK_CORS,
      );
    }

    // ── 출퇴근 ──
    let m = rawPath.match(/^\/api\/attendance\/([^/]+)$/);
    if (m) {
      if (method !== "PATCH") return methodNotAllowed();
      const id = svc.parseId(m[1], "attendance id");
      const body = svc.asRecord(await readJson(request));
      const attendance = await svc.setAttendanceStatus(repo, id, body.status, now);
      return json({ ok: true, attendance, overview: await overview() });
    }

    // ── 청소 ──
    m = rawPath.match(/^\/api\/cleaning\/([^/]+)$/);
    if (m) {
      if (method !== "PATCH") return methodNotAllowed();
      const storeId = svc.parseId(m[1], "store id");
      const cleaning = await svc.updateCleaning(repo, storeId, await readJson(request), now);
      return json({ ok: true, cleaning, overview: await overview() });
    }

    // ── 민원 ──
    if (rawPath === "/api/complaints") {
      if (method !== "POST") return methodNotAllowed();
      const result = await svc.createComplaint(repo, await readJson(request), now, "dashboard");
      return json({ ok: true, complaint: result.complaint, auto_reply: result.autoReply, overview: await overview() }, 201);
    }
    m = rawPath.match(/^\/api\/complaints\/([^/]+)\/reply$/);
    if (m) {
      if (method !== "POST") return methodNotAllowed();
      const id = svc.parseId(m[1], "complaint id");
      const result = await svc.replyComplaint(repo, id, await readJson(request), now);
      return json({ ok: true, complaint: result.complaint, message: result.message, overview: await overview() });
    }
    m = rawPath.match(/^\/api\/complaints\/([^/]+)\/resolve$/);
    if (m) {
      if (method !== "POST") return methodNotAllowed();
      const id = svc.parseId(m[1], "complaint id");
      const complaint = await svc.resolveComplaint(repo, id, now);
      return json({ ok: true, complaint, overview: await overview() });
    }

    // ── 카톡 자동응답 템플릿 ──
    m = rawPath.match(/^\/api\/templates\/([^/]+)$/);
    if (m) {
      if (method !== "PATCH") return methodNotAllowed();
      const id = svc.parseId(m[1], "template id");
      const template = await svc.updateTemplate(repo, id, await readJson(request), now);
      return json({ ok: true, template, overview: await overview() });
    }

    // ── 키오스크 ──
    if (rawPath === "/api/kiosk/simulate") {
      if (method !== "POST") return methodNotAllowed();
      const snapshots = await svc.simulateKioskSync(repo, await readJson(request), now);
      return json({ ok: true, snapshots, overview: await overview() });
    }

    // ── 매장·연동 설정 ──
    m = rawPath.match(/^\/api\/stores\/([^/]+)$/);
    if (m) {
      if (method !== "PATCH") return methodNotAllowed();
      const storeId = svc.parseId(m[1], "store id");
      const store = await svc.updateStoreIntegration(repo, storeId, await readJson(request));
      return json({ ok: true, store, overview: await overview() });
    }

    if (rawPath === "/api/settings") {
      if (method === "GET") return json({ ok: true, settings: await svc.getSettingsView(repo), overview: await overview() });
      if (method !== "PATCH") return methodNotAllowed();
      const settings = await svc.updateIntegrationSettings(repo, await readJson(request), now);
      return json({ ok: true, settings, overview: await overview() });
    }

    if (rawPath === "/api/integrations/kiosk/test") {
      if (method !== "POST") return methodNotAllowed();
      const body = svc.asRecord(await readJson(request));
      const storeId = svc.parseId(String(body.store_id ?? ""), "store_id");
      const result = await svc.testKioskIntegration(repo, storeId, ctx.origin, now);
      return json({ ok: true, result, overview: await overview() });
    }

    return json({ error: "NOT_FOUND", message: "알 수 없는 API 경로입니다." }, 404);
  } catch (err) {
    if (err instanceof ApiError) {
      return json({ error: err.code, message: err.message }, err.status, rawPath.startsWith("/api/webhooks/") ? WEBHOOK_CORS : {});
    }
    console.error("Unhandled API error:", err);
    return json({ error: "INTERNAL_ERROR", message: "서버 내부 오류가 발생했습니다." }, 500);
  }
}
