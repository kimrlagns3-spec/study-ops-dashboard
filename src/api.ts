import type {
  Attendance,
  AutoReplyResult,
  CleaningAreas,
  CleaningLog,
  Complaint,
  KakaoMessage,
  KakaoTemplate,
  KioskSnapshot,
  KioskTestResult,
  Overview,
  SettingsView,
  Store,
} from "../shared/types";

export class ApiClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      accept: "application/json",
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? (JSON.parse(text) as unknown) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const body = data as { message?: string } | null;
    throw new ApiClientError(body?.message ?? `요청에 실패했습니다. (${res.status})`, res.status);
  }
  return data as T;
}

const send = <T>(path: string, method: string, body?: unknown) =>
  request<T>(path, { method, body: body !== undefined ? JSON.stringify(body) : undefined });

export interface OverviewResponse extends Overview {}

export interface MutationBase {
  ok: true;
  overview: Overview;
}

export const api = {
  overview: () => request<Overview>("/api/overview"),
  health: () => request<{ ok: boolean; storage: "d1" | "memory" }>("/api/health"),

  setAttendanceStatus: (id: number, status: string) =>
    send<MutationBase & { attendance: Attendance }>(`/api/attendance/${id}`, "PATCH", { status }),

  updateCleaning: (storeId: number, patch: { status?: string; areas?: Partial<CleaningAreas> }) =>
    send<MutationBase & { cleaning: CleaningLog }>(`/api/cleaning/${storeId}`, "PATCH", patch),

  createComplaint: (input: { store_id: number; nickname: string; message: string; category?: string }) =>
    send<MutationBase & { complaint: Complaint; auto_reply: AutoReplyResult }>("/api/complaints", "POST", input),

  replyComplaint: (id: number, text?: string) =>
    send<MutationBase & { complaint: Complaint; message: KakaoMessage }>(
      `/api/complaints/${id}/reply`,
      "POST",
      text ? { text } : {},
    ),

  resolveComplaint: (id: number) =>
    send<MutationBase & { complaint: Complaint }>(`/api/complaints/${id}/resolve`, "POST", {}),

  updateTemplate: (id: number, patch: Partial<Pick<KakaoTemplate, "enabled" | "template" | "keywords" | "title" | "category">>) =>
    send<MutationBase & { template: KakaoTemplate }>(`/api/templates/${id}`, "PATCH", patch),

  simulateKiosk: (storeId?: number) =>
    send<MutationBase & { snapshots: KioskSnapshot[] }>(
      "/api/kiosk/simulate",
      "POST",
      storeId !== undefined ? { store_id: storeId } : {},
    ),

  updateStore: (id: number, patch: { kiosk_mode?: "demo" | "webhook"; webhook_url?: string | null }) =>
    send<MutationBase & { store: Store }>(`/api/stores/${id}`, "PATCH", patch),

  updateSettings: (patch: { kiosk_api_key?: string; kakao_webhook_token?: string }) =>
    send<MutationBase & { settings: SettingsView }>("/api/settings", "PATCH", patch),

  testKiosk: (storeId: number) =>
    send<{ ok: true; result: KioskTestResult; overview: Overview }>("/api/integrations/kiosk/test", "POST", {
      store_id: storeId,
    }),
};
