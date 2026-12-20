// Cloudflare Worker 진입점.
// - /api/* → API 라우터 (D1 저장소, D1 미연결 시 인메모리 시드 폴백)
// - 그 외 경로 → Static Assets(dist/client) 서빙
import { handleApi } from "./api";
import { D1OpsRepository, MemoryOpsRepository, type OpsRepository } from "./repository";

export interface Env {
  DB?: D1Database;
  ASSETS?: Fetcher;
  KIOSK_API_KEY?: string;
  KAKAO_WEBHOOK_TOKEN?: string;
  ALLOW_MEMORY_FALLBACK?: string;
}

const state = globalThis as unknown as {
  __studycafeMemoryRepo?: MemoryOpsRepository;
  __studycafeD1Ready?: boolean | null;
};

function memoryRepo(): MemoryOpsRepository {
  if (!state.__studycafeMemoryRepo) state.__studycafeMemoryRepo = new MemoryOpsRepository();
  return state.__studycafeMemoryRepo;
}

async function resolveRepo(env: Env): Promise<{ repo: OpsRepository; storage: "d1" | "memory" }> {
  const fallbackAllowed = env.ALLOW_MEMORY_FALLBACK !== "false";
  if (env.DB) {
    try {
      if (state.__studycafeD1Ready === undefined || state.__studycafeD1Ready === null) {
        const row = await env.DB.prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'stores'",
        ).first();
        state.__studycafeD1Ready = Boolean(row);
      }
      if (state.__studycafeD1Ready) {
        return { repo: new D1OpsRepository(env.DB), storage: "d1" };
      }
    } catch (err) {
      console.error("D1 연결 확인 실패 — 인메모리 저장소로 대체합니다:", err);
    }
  }
  if (!env.DB || fallbackAllowed) {
    return { repo: memoryRepo(), storage: "memory" };
  }
  throw new Error("D1 database is not migrated and ALLOW_MEMORY_FALLBACK=false");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      try {
        const { repo, storage } = await resolveRepo(env);
        return await handleApi(request, repo, {
          now: () => new Date(),
          storage,
          origin: url.origin,
          envDefaults: {
            kioskApiKey: env.KIOSK_API_KEY,
            kakaoToken: env.KAKAO_WEBHOOK_TOKEN,
          },
        });
      } catch (err) {
        console.error("API dispatch error:", err);
        return new Response(
          JSON.stringify({ error: "INTERNAL_ERROR", message: "서버 내부 오류가 발생했습니다." }),
          { status: 500, headers: { "content-type": "application/json; charset=utf-8" } },
        );
      }
    }

    if (env.ASSETS) {
      // html_handling: "none" 설정에서는 "/" 를 index.html 로 직접 매핑해 줘야 한다.
      if (url.pathname === "/" || url.pathname === "") {
        return env.ASSETS.fetch(new Request(new URL("/index.html", url), request));
      }
      return env.ASSETS.fetch(request);
    }
    return new Response("Not Found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
