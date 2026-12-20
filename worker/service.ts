// 비즈니스 로직 계층: 저장소(OpsRepository) 위에서 KPI·타임라인 계산, 민원 자동응답,
// 키오스크 웹훅 수집, 연동 설정을 처리한다.
import type {
  Attendance,
  AttendanceStatus,
  AutoReplyResult,
  CleaningAreas,
  CleaningLog,
  CleaningStatus,
  Complaint,
  ComplaintCategory,
  ComplaintStatus,
  KakaoMessage,
  KakaoTemplate,
  KioskSnapshot,
  KioskTestResult,
  Overview,
  SettingsView,
  Store,
  StoreSummary,
  TimelineEvent,
} from "../shared/types";
import {
  ATTENDANCE_STATUS_LABEL,
  CATEGORY_LABEL,
  ROLE_LABEL,
} from "../shared/types";
import { formatTimeKst, kstDateKey } from "../shared/time";
import { buildSeed } from "./seed";
import type { OpsRepository } from "./repository";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface EnvDefaults {
  kioskApiKey?: string;
  kakaoToken?: string;
}

const FALLBACK_REPLY = "확인했습니다. 잠시만 기다려 주세요. 바로 도와드리겠습니다.";

const ATTENDANCE_STATUSES: AttendanceStatus[] = ["present", "late", "absent", "off"];
const CLEANING_STATUSES: CleaningStatus[] = ["pending", "in_progress", "done"];
const CATEGORIES: ComplaintCategory[] = ["noise", "hvac", "payment", "facility", "wifi", "other"];

// ── 입력 검증 도우미 ────────────────────────────────────────────────

export function asRecord(value: unknown, label = "요청 본문"): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ApiError(400, "INVALID_BODY", `${label}이(가) JSON 객체여야 합니다.`);
  }
  return value as Record<string, unknown>;
}

export function requireString(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ApiError(400, "INVALID_FIELD", `${field} 값이 필요합니다.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new ApiError(400, "INVALID_FIELD", `${field} 은(는) ${maxLength}자를 넘을 수 없습니다.`);
  }
  return trimmed;
}

export function optionalString(value: unknown, field: string, maxLength: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new ApiError(400, "INVALID_FIELD", `${field} 은(는) 문자열이어야 합니다.`);
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new ApiError(400, "INVALID_FIELD", `${field} 은(는) ${maxLength}자를 넘을 수 없습니다.`);
  }
  return trimmed;
}

export function requireInt(value: unknown, field: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new ApiError(400, "INVALID_FIELD", `${field} 은(는) 정수여야 합니다.`);
  }
  if (value < min || value > max) {
    throw new ApiError(400, "INVALID_FIELD", `${field} 은(는) ${min}~${max} 범위여야 합니다.`);
  }
  return value;
}

export function parseId(raw: string, label = "id"): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(400, "INVALID_ID", `${label} 가 올바르지 않습니다.`);
  return n;
}

// ── 초기 시드 · 일자 롤오버 ─────────────────────────────────────────

export async function ensureReady(repo: OpsRepository, now: Date, envDefaults?: EnvDefaults): Promise<void> {
  const date = kstDateKey(now);
  let stores = await repo.listStores();
  if (stores.length === 0) {
    try {
      await repo.seedInitial(buildSeed(now));
    } catch (err) {
      // 동시 요청으로 이미 시드된 경우 UNIQUE 충돌이 날 수 있다. 그때는 무시하고 계속한다.
      stores = await repo.listStores();
      if (stores.length === 0) throw err;
    }
    stores = await repo.listStores();
  }

  // 일자 롤오버: 오늘 출퇴근 행이 없으면 직전 근무일 명단을 '휴무' 상태로 복사해 둔다.
  const attendance = await repo.listAttendance(date);
  if (attendance.length === 0) {
    const prevDate = await repo.latestAttendanceDateBefore(date);
    if (prevDate) {
      const prev = await repo.listAttendance(prevDate);
      for (const row of prev) {
        await repo.insertAttendance({
          storeId: row.storeId,
          workDate: date,
          role: row.role,
          name: row.name,
          phone: row.phone,
          status: "off",
          checkInAt: null,
          checkOutAt: null,
          note: null,
          updatedAt: now.toISOString(),
        });
      }
    }
  }

  const cleaning = await repo.listCleaning(date);
  const haveCleaning = new Set(cleaning.map((c) => c.storeId));
  for (const store of stores) {
    if (!haveCleaning.has(store.id)) {
      await repo.insertCleaning({
        storeId: store.id,
        workDate: date,
        status: "pending",
        areas: { reading: false, lounge: false, restroom: false, recycling: false },
        assignee: null,
        startedAt: null,
        completedAt: null,
        updatedAt: now.toISOString(),
      });
    }
  }

  if (envDefaults) {
    const pairs: Array<[string, string | undefined]> = [
      ["kiosk_api_key", envDefaults.kioskApiKey],
      ["kakao_webhook_token", envDefaults.kakaoToken],
    ];
    for (const [key, val] of pairs) {
      if (val && val.trim()) {
        const current = await repo.getSetting(key);
        if (current === null) await repo.setSetting(key, val.trim(), now.toISOString());
      }
    }
  }
}

// ── 설정 뷰 ─────────────────────────────────────────────────────────

function maskHint(value: string | null): string | null {
  if (!value) return null;
  if (value.length <= 4) return "••••";
  return `••••${value.slice(-4)}`;
}

export async function getSettingsView(repo: OpsRepository): Promise<SettingsView> {
  const [kioskKey, kakaoToken] = await Promise.all([
    repo.getSetting("kiosk_api_key"),
    repo.getSetting("kakao_webhook_token"),
  ]);
  return {
    hasKioskApiKey: Boolean(kioskKey && kioskKey.length > 0),
    kioskApiKeyHint: maskHint(kioskKey),
    hasKakaoToken: Boolean(kakaoToken && kakaoToken.length > 0),
    kakaoTokenHint: maskHint(kakaoToken),
    kioskWebhookPath: "/api/webhooks/kiosk",
    kakaoWebhookPath: "/api/webhooks/kakao",
  };
}

// ── 오버뷰(KPI·매장 요약·타임라인) ─────────────────────────────────

export async function buildOverview(
  repo: OpsRepository,
  now: Date,
  storage: "d1" | "memory",
): Promise<Overview> {
  const date = kstDateKey(now);
  const [stores, attendance, cleaning, complaints, templates, snapshots, messages, settings] = await Promise.all([
    repo.listStores(),
    repo.listAttendance(date),
    repo.listCleaning(date),
    repo.listComplaints(date),
    repo.listTemplates(),
    repo.listSnapshots(date),
    repo.listMessages(date),
    getSettingsView(repo),
  ]);

  const storeById = new Map(stores.map((s) => [s.id, s]));

  const summaries: StoreSummary[] = stores.map((store) => {
    const storeStaff = attendance.filter((a) => a.storeId === store.id);
    const manager = storeStaff.find((a) => a.role === "manager") ?? null;
    const cleaner = storeStaff.find((a) => a.role === "cleaner") ?? null;

    const storeSnaps = snapshots.filter((s) => s.storeId === store.id);
    const latestSnap = storeSnaps.length > 0 ? storeSnaps[storeSnaps.length - 1] : null;
    const occupiedSeats = latestSnap?.occupiedSeats ?? 0;
    const totalSeats = latestSnap?.totalSeats ?? store.totalSeats;
    const occupancyRate = totalSeats > 0 ? Math.round((occupiedSeats / totalSeats) * 100) : 0;

    const clean: CleaningLog = cleaning.find((c) => c.storeId === store.id) ?? {
      id: 0,
      storeId: store.id,
      workDate: date,
      status: "pending",
      areas: { reading: false, lounge: false, restroom: false, recycling: false },
      assignee: null,
      startedAt: null,
      completedAt: null,
      updatedAt: now.toISOString(),
    };

    const storeComplaints = complaints.filter((c) => c.storeId === store.id);
    const openComplaints = storeComplaints.filter((c) => c.status === "received").length;

    const staffScheduled = storeStaff.filter((a) => a.status !== "off").length;
    const staffPresent = storeStaff.filter((a) => a.status === "present" || a.status === "late").length;
    const staffAbsent = storeStaff.filter((a) => a.status === "absent").length;

    const alertReasons: string[] = [];
    if (staffAbsent > 0) alertReasons.push(`결근 ${staffAbsent}명 · 대체 인력 필요`);
    if (clean.status === "pending") alertReasons.push("청소 미시작");
    else if (clean.status === "in_progress") alertReasons.push("청소 진행중 · 미완료");
    if (openComplaints > 0) alertReasons.push(`미처리 민원 ${openComplaints}건`);

    return {
      store,
      occupiedSeats,
      totalSeats,
      occupancyRate,
      revenueToday: latestSnap?.revenueToday ?? 0,
      lastSyncAt: latestSnap?.capturedAt ?? null,
      lastSyncSource: latestSnap?.source ?? null,
      manager,
      cleaner,
      cleaning: clean,
      openComplaints,
      totalComplaints: storeComplaints.length,
      staffScheduled,
      staffPresent,
      staffAbsent,
      alert: alertReasons.length > 0,
      alertReasons,
    };
  });

  const totalSeats = summaries.reduce((sum, s) => sum + s.totalSeats, 0);
  const occupiedSeats = summaries.reduce((sum, s) => sum + s.occupiedSeats, 0);
  const cleaningDone = summaries.filter((s) => s.cleaning.status === "done").length;

  const kpi = {
    storeCount: stores.length,
    staffPresent: summaries.reduce((sum, s) => sum + s.staffPresent, 0),
    staffScheduled: summaries.reduce((sum, s) => sum + s.staffScheduled, 0),
    staffAbsent: summaries.reduce((sum, s) => sum + s.staffAbsent, 0),
    staffLate: attendance.filter((a) => a.status === "late").length,
    cleaningDone,
    cleaningTotal: stores.length,
    cleaningRate: stores.length > 0 ? Math.round((cleaningDone / stores.length) * 100) : 0,
    occupiedSeats,
    totalSeats,
    occupancyRate: totalSeats > 0 ? Math.round((occupiedSeats / totalSeats) * 100) : 0,
    openComplaints: complaints.filter((c) => c.status === "received").length,
    autoRepliesToday: messages.filter((m) => m.kind === "auto").length,
    manualRepliesToday: messages.filter((m) => m.kind === "manual").length,
    revenueToday: summaries.reduce((sum, s) => sum + s.revenueToday, 0),
    alertStoreCount: summaries.filter((s) => s.alert).length,
  };

  const timeline = buildTimeline({ stores, storeById, attendance, cleaning, complaints, snapshots, messages });

  return {
    today: date,
    generatedAt: now.toISOString(),
    storage,
    kpi,
    stores: summaries,
    complaints,
    templates,
    messages,
    timeline,
    settings,
  };
}

function buildTimeline(input: {
  stores: Store[];
  storeById: Map<number, Store>;
  attendance: Attendance[];
  cleaning: CleaningLog[];
  complaints: Complaint[];
  snapshots: KioskSnapshot[];
  messages: KakaoMessage[];
}): TimelineEvent[] {
  const { storeById, attendance, cleaning, complaints, snapshots, messages } = input;
  const events: TimelineEvent[] = [];
  const shortName = (storeId: number) => storeById.get(storeId)?.shortName ?? "매장";

  for (const snap of snapshots) {
    const rate = snap.totalSeats > 0 ? Math.round((snap.occupiedSeats / snap.totalSeats) * 100) : 0;
    events.push({
      id: `kiosk-${snap.id}`,
      at: snap.capturedAt,
      kind: "kiosk",
      filter: "kiosk",
      storeId: snap.storeId,
      storeName: shortName(snap.storeId),
      title: `${shortName(snap.storeId)} 키오스크 동기화`,
      detail: `${snap.occupiedSeats}/${snap.totalSeats}석 · 가동률 ${rate}% · ${snap.source === "webhook" ? "실제 웹훅" : "데모 시뮬레이터"}`,
      badge: "키오스크",
      tone: snap.source === "webhook" ? "info" : "neutral",
    });
  }

  for (const row of attendance) {
    const role = ROLE_LABEL[row.role];
    const name = `${shortName(row.storeId)} ${role} ${row.name}`;
    if (row.checkInAt) {
      events.push({
        id: `att-${row.id}-in`,
        at: row.checkInAt,
        kind: "attendance",
        filter: "attendance",
        storeId: row.storeId,
        storeName: shortName(row.storeId),
        title: `${name} 출근`,
        detail: row.status === "late" ? `지각 출근 · ${formatTimeKst(row.checkInAt)} 기록` : `${formatTimeKst(row.checkInAt)} 출근 기록`,
        badge: row.status === "late" ? "지각" : "출근",
        tone: row.status === "late" ? "warn" : "ok",
      });
    } else if (row.status === "absent") {
      events.push({
        id: `att-${row.id}-absent`,
        at: row.updatedAt,
        kind: "attendance",
        filter: "attendance",
        storeId: row.storeId,
        storeName: shortName(row.storeId),
        title: `${name} 결근`,
        detail: row.note ?? "출근 기록 없음",
        badge: "결근",
        tone: "danger",
      });
    }
    if (row.checkOutAt) {
      events.push({
        id: `att-${row.id}-out`,
        at: row.checkOutAt,
        kind: "attendance",
        filter: "attendance",
        storeId: row.storeId,
        storeName: shortName(row.storeId),
        title: `${name} 퇴근`,
        detail: `${formatTimeKst(row.checkOutAt)} 퇴근 기록`,
        badge: "퇴근",
        tone: "neutral",
      });
    }
  }

  for (const log of cleaning) {
    if (log.status === "done" && log.completedAt) {
      events.push({
        id: `clean-${log.id}-done`,
        at: log.completedAt,
        kind: "cleaning",
        filter: "attendance",
        storeId: log.storeId,
        storeName: shortName(log.storeId),
        title: `${shortName(log.storeId)} 청소 완료`,
        detail: `열람실·휴게실·화장실·분리수거 체크 완료${log.assignee ? ` · 담당 ${log.assignee}` : ""}`,
        badge: "청소",
        tone: "ok",
      });
    } else if (log.status === "in_progress" && log.startedAt) {
      events.push({
        id: `clean-${log.id}-start`,
        at: log.startedAt,
        kind: "cleaning",
        filter: "attendance",
        storeId: log.storeId,
        storeName: shortName(log.storeId),
        title: `${shortName(log.storeId)} 청소 시작`,
        detail: `진행중${log.assignee ? ` · 담당 ${log.assignee}` : ""}`,
        badge: "청소",
        tone: "info",
      });
    }
  }

  for (const c of complaints) {
    events.push({
      id: `cmp-${c.id}`,
      at: c.createdAt,
      kind: "complaint",
      filter: "complaint",
      storeId: c.storeId,
      storeName: shortName(c.storeId),
      title: `${shortName(c.storeId)} 카톡 민원 접수 · ${c.nickname}`,
      detail: `[${CATEGORY_LABEL[c.category]}] ${c.message}`,
      badge: CATEGORY_LABEL[c.category],
      tone: c.status === "received" ? "warn" : "info",
    });
  }

  for (const m of messages) {
    const truncated = m.body.length > 80 ? `${m.body.slice(0, 80)}…` : m.body;
    events.push({
      id: `msg-${m.id}`,
      at: m.sentAt,
      kind: "kakao",
      filter: "complaint",
      storeId: m.storeId,
      storeName: shortName(m.storeId),
      title: `${shortName(m.storeId)} ${m.kind === "auto" ? "자동 카톡 발송" : "카톡 답장 발송"} · ${m.nickname}`,
      detail: truncated,
      badge: m.kind === "auto" ? "자동발송" : "수동발송",
      tone: m.kind === "auto" ? "info" : "ok",
    });
  }

  return events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
}

// ── 출퇴근 ──────────────────────────────────────────────────────────

export async function setAttendanceStatus(
  repo: OpsRepository,
  id: number,
  status: unknown,
  now: Date,
): Promise<Attendance> {
  if (typeof status !== "string" || !ATTENDANCE_STATUSES.includes(status as AttendanceStatus)) {
    throw new ApiError(400, "INVALID_STATUS", "status 는 present, late, absent, off 중 하나여야 합니다.");
  }
  const next = status as AttendanceStatus;
  const current = await repo.getAttendance(id);
  if (!current) throw new ApiError(404, "ATTENDANCE_NOT_FOUND", "출퇴근 기록을 찾을 수 없습니다.");

  const ts = now.toISOString();
  let patch: Parameters<OpsRepository["updateAttendance"]>[1];
  if (next === "present") {
    patch = { status: next, checkInAt: current.checkInAt ?? ts, checkOutAt: null, note: null, updatedAt: ts };
  } else if (next === "late") {
    patch = { status: next, checkInAt: current.checkInAt ?? ts, checkOutAt: null, note: "지각 출근", updatedAt: ts };
  } else if (next === "absent") {
    patch = { status: next, checkInAt: null, checkOutAt: null, note: "대체 인력 확인 필요", updatedAt: ts };
  } else {
    patch = { status: next, checkInAt: null, checkOutAt: null, note: "휴무", updatedAt: ts };
  }
  const updated = await repo.updateAttendance(id, patch);
  if (!updated) throw new ApiError(404, "ATTENDANCE_NOT_FOUND", "출퇴근 기록을 찾을 수 없습니다.");
  return updated;
}

// ── 청소 ────────────────────────────────────────────────────────────

export async function updateCleaning(
  repo: OpsRepository,
  storeId: number,
  input: unknown,
  now: Date,
): Promise<CleaningLog> {
  const body = asRecord(input);
  const date = kstDateKey(now);
  const log = await repo.getCleaning(storeId, date);
  if (!log) throw new ApiError(404, "CLEANING_NOT_FOUND", "오늘의 청소 기록을 찾을 수 없습니다.");

  if (body.status !== undefined) {
    if (typeof body.status !== "string" || !CLEANING_STATUSES.includes(body.status as CleaningStatus)) {
      throw new ApiError(400, "INVALID_STATUS", "status 는 pending, in_progress, done 중 하나여야 합니다.");
    }
  }
  let areas: CleaningAreas = { ...log.areas };
  if (body.areas !== undefined) {
    const raw = asRecord(body.areas, "areas");
    for (const key of ["reading", "lounge", "restroom", "recycling"] as const) {
      if (raw[key] !== undefined) {
        if (typeof raw[key] !== "boolean") {
          throw new ApiError(400, "INVALID_FIELD", `areas.${key} 은(는) boolean 이어야 합니다.`);
        }
        areas[key] = raw[key] as boolean;
      }
    }
  }

  const ts = now.toISOString();
  let status: CleaningStatus = log.status;
  let startedAt = log.startedAt;
  let completedAt = log.completedAt;
  const allDone = areas.reading && areas.lounge && areas.restroom && areas.recycling;
  const anyDone = areas.reading || areas.lounge || areas.restroom || areas.recycling;

  if (body.status !== undefined) {
    const requested = body.status as CleaningStatus;
    if (requested === "pending") {
      status = "pending";
      areas = { reading: false, lounge: false, restroom: false, recycling: false };
      startedAt = null;
      completedAt = null;
    } else if (requested === "in_progress") {
      status = "in_progress";
      startedAt = startedAt ?? ts;
      completedAt = null;
    } else {
      status = "done";
      areas = { reading: true, lounge: true, restroom: true, recycling: true };
      startedAt = startedAt ?? ts;
      completedAt = ts;
    }
  } else if (body.areas !== undefined) {
    if (allDone) {
      status = "done";
      startedAt = startedAt ?? ts;
      completedAt = completedAt ?? ts;
    } else if (log.status === "done") {
      status = "in_progress";
      completedAt = null;
    } else if (anyDone) {
      status = "in_progress";
      startedAt = startedAt ?? ts;
      completedAt = null;
    } else {
      status = "pending";
      startedAt = null;
      completedAt = null;
    }
  }

  const updated = await repo.updateCleaning(log.id, { status, areas, startedAt, completedAt, updatedAt: ts });
  if (!updated) throw new ApiError(404, "CLEANING_NOT_FOUND", "오늘의 청소 기록을 찾을 수 없습니다.");
  return updated;
}

// ── 민원 · 카톡 자동응답 ────────────────────────────────────────────

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, "");
}

export function matchTemplate(templates: KakaoTemplate[], message: string): KakaoTemplate | null {
  const haystack = normalize(message);
  for (const tpl of templates) {
    if (!tpl.enabled) continue;
    for (const keyword of tpl.keywords) {
      const needle = normalize(keyword);
      if (needle.length > 0 && haystack.includes(needle)) return tpl;
    }
  }
  return null;
}

export function renderTemplate(template: string, nickname: string, storeShortName: string): string {
  return template.replaceAll("{name}", nickname).replaceAll("{store}", storeShortName);
}

interface ComplaintInput {
  storeId: number;
  nickname: string;
  message: string;
  category?: ComplaintCategory;
  channel: string;
}

function parseComplaintInput(body: Record<string, unknown>, channel: string): ComplaintInput {
  let storeId: number;
  if (typeof body.store_id === "number") {
    storeId = requireInt(body.store_id, "store_id", 1);
  } else if (typeof body.store_id === "string" && body.store_id.trim() !== "") {
    storeId = parseId(body.store_id, "store_id");
  } else {
    throw new ApiError(400, "INVALID_FIELD", "store_id 값이 필요합니다.");
  }
  const nickname = requireString(body.nickname, "nickname", 30);
  const message = requireString(body.message, "message", 500);
  let category: ComplaintCategory | undefined;
  if (body.category !== undefined && body.category !== null && body.category !== "") {
    if (typeof body.category !== "string" || !CATEGORIES.includes(body.category as ComplaintCategory)) {
      throw new ApiError(400, "INVALID_FIELD", "category 가 올바르지 않습니다.");
    }
    category = body.category as ComplaintCategory;
  }
  return { storeId, nickname, message, category, channel };
}

export async function createComplaint(
  repo: OpsRepository,
  input: unknown,
  now: Date,
  channel = "kakao",
): Promise<{ complaint: Complaint; autoReply: AutoReplyResult }> {
  const body = asRecord(input);
  const parsed = parseComplaintInput(body, typeof body.channel === "string" && body.channel.trim() ? body.channel.trim() : channel);
  const store = await repo.getStore(parsed.storeId);
  if (!store) throw new ApiError(404, "STORE_NOT_FOUND", "매장을 찾을 수 없습니다.");

  const templates = await repo.listTemplates();
  const matched = matchTemplate(templates, parsed.message);
  const ts = now.toISOString();
  const date = kstDateKey(now);

  let complaint = await repo.insertComplaint({
    storeId: store.id,
    workDate: date,
    channel: parsed.channel,
    nickname: parsed.nickname,
    category: parsed.category ?? matched?.category ?? "other",
    message: parsed.message,
    status: "received",
    replyText: null,
    templateId: null,
    createdAt: ts,
    updatedAt: ts,
  });

  let autoReply: AutoReplyResult = { sent: false, text: null, templateId: null, templateTitle: null, messageId: null };

  if (matched) {
    const text = renderTemplate(matched.template, parsed.nickname, store.shortName);
    const message = await repo.insertMessage({
      storeId: store.id,
      workDate: date,
      complaintId: complaint.id,
      nickname: parsed.nickname,
      body: text,
      kind: "auto",
      templateId: matched.id,
      sentAt: ts,
    });
    const updated = await repo.updateComplaint(complaint.id, {
      status: "auto_replied",
      replyText: text,
      templateId: matched.id,
      updatedAt: ts,
    });
    if (updated) complaint = updated;
    autoReply = { sent: true, text, templateId: matched.id, templateTitle: matched.title, messageId: message.id };
  }

  return { complaint, autoReply };
}

export async function replyComplaint(
  repo: OpsRepository,
  id: number,
  input: unknown,
  now: Date,
): Promise<{ complaint: Complaint; message: KakaoMessage }> {
  const body = input === undefined || input === null ? {} : asRecord(input);
  const complaint = await repo.getComplaint(id);
  if (!complaint) throw new ApiError(404, "COMPLAINT_NOT_FOUND", "민원을 찾을 수 없습니다.");
  const store = await repo.getStore(complaint.storeId);
  if (!store) throw new ApiError(404, "STORE_NOT_FOUND", "매장을 찾을 수 없습니다.");

  let text = optionalString(body.text, "text", 500);
  if (!text) {
    text = complaint.replyText ?? undefined;
    if (!text) {
      const templates = await repo.listTemplates();
      const matched = matchTemplate(templates, complaint.message);
      text = matched ? renderTemplate(matched.template, complaint.nickname, store.shortName) : FALLBACK_REPLY;
    }
  }
  const ts = now.toISOString();
  const date = kstDateKey(now);
  const message = await repo.insertMessage({
    storeId: store.id,
    workDate: date,
    complaintId: complaint.id,
    nickname: complaint.nickname,
    body: text,
    kind: "manual",
    templateId: complaint.templateId,
    sentAt: ts,
  });
  const nextStatus: ComplaintStatus = complaint.status === "resolved" ? "resolved" : "auto_replied";
  const updated = await repo.updateComplaint(complaint.id, {
    status: nextStatus,
    replyText: text,
    updatedAt: ts,
  });
  if (!updated) throw new ApiError(404, "COMPLAINT_NOT_FOUND", "민원을 찾을 수 없습니다.");
  return { complaint: updated, message };
}

export async function resolveComplaint(repo: OpsRepository, id: number, now: Date): Promise<Complaint> {
  const complaint = await repo.getComplaint(id);
  if (!complaint) throw new ApiError(404, "COMPLAINT_NOT_FOUND", "민원을 찾을 수 없습니다.");
  const updated = await repo.updateComplaint(id, { status: "resolved", updatedAt: now.toISOString() });
  if (!updated) throw new ApiError(404, "COMPLAINT_NOT_FOUND", "민원을 찾을 수 없습니다.");
  return updated;
}

export async function updateTemplate(
  repo: OpsRepository,
  id: number,
  input: unknown,
  now: Date,
): Promise<KakaoTemplate> {
  const body = asRecord(input);
  const existing = await repo.getTemplate(id);
  if (!existing) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "템플릿을 찾을 수 없습니다.");

  const patch: Parameters<OpsRepository["updateTemplate"]>[1] = {};
  if (body.title !== undefined) patch.title = requireString(body.title, "title", 40);
  if (body.template !== undefined) patch.template = requireString(body.template, "template", 500);
  if (body.category !== undefined) {
    if (typeof body.category !== "string" || !CATEGORIES.includes(body.category as ComplaintCategory)) {
      throw new ApiError(400, "INVALID_FIELD", "category 가 올바르지 않습니다.");
    }
    patch.category = body.category as ComplaintCategory;
  }
  if (body.keywords !== undefined) {
    if (!Array.isArray(body.keywords)) throw new ApiError(400, "INVALID_FIELD", "keywords 는 문자열 배열이어야 합니다.");
    const cleaned: string[] = [];
    for (const raw of body.keywords) {
      if (typeof raw !== "string") throw new ApiError(400, "INVALID_FIELD", "keywords 항목은 문자열이어야 합니다.");
      const k = raw.trim();
      if (k && !cleaned.includes(k) && k.length <= 30) cleaned.push(k);
    }
    if (cleaned.length === 0) throw new ApiError(400, "INVALID_FIELD", "키워드를 하나 이상 입력하세요.");
    if (cleaned.length > 20) throw new ApiError(400, "INVALID_FIELD", "키워드는 최대 20개까지 입력할 수 있습니다.");
    patch.keywords = cleaned;
  }
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") throw new ApiError(400, "INVALID_FIELD", "enabled 는 boolean 이어야 합니다.");
    patch.enabled = body.enabled;
  }
  patch.updatedAt = now.toISOString();

  const updated = await repo.updateTemplate(id, patch);
  if (!updated) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "템플릿을 찾을 수 없습니다.");
  return updated;
}

// ── 키오스크 ────────────────────────────────────────────────────────

function latestSnapshotFor(snapshots: KioskSnapshot[], storeId: number): KioskSnapshot | null {
  const list = snapshots.filter((s) => s.storeId === storeId);
  return list.length > 0 ? list[list.length - 1] : null;
}

export async function simulateKioskSync(
  repo: OpsRepository,
  input: unknown,
  now: Date,
): Promise<KioskSnapshot[]> {
  const body = input === undefined || input === null ? {} : asRecord(input);
  let targets: Store[];
  if (body.store_id !== undefined && body.store_id !== null) {
    const store = await repo.getStore(parseId(String(body.store_id), "store_id"));
    if (!store) throw new ApiError(404, "STORE_NOT_FOUND", "매장을 찾을 수 없습니다.");
    targets = [store];
  } else {
    const all = await repo.listStores();
    const demoStores = all.filter((s) => s.kioskMode === "demo");
    targets = demoStores.length > 0 ? demoStores : all;
  }

  const date = kstDateKey(now);
  const snapshots = await repo.listSnapshots(date);
  const ts = now.toISOString();
  const created: KioskSnapshot[] = [];

  for (const store of targets) {
    const prev = latestSnapshotFor(snapshots, store.id);
    const totalSeats = prev?.totalSeats ?? store.totalSeats;
    const prevOccupied = prev?.occupiedSeats ?? Math.round(totalSeats * 0.45);
    // 데모 시뮬레이터: 현재 좌석에서 ±약간 변동, 좌석의 15% ~ 100% 범위 유지
    const wave = Math.sin(now.getTime() / 600_000 + store.id * 1.7);
    const delta = Math.round(wave * 5 + (Math.random() * 6 - 3));
    const occupiedSeats = Math.min(totalSeats, Math.max(Math.round(totalSeats * 0.15), prevOccupied + delta));
    const revenueToday = (prev?.revenueToday ?? 0) + (Math.floor(Math.random() * 12) + 4) * 1000;
    const snap = await repo.insertSnapshot({
      storeId: store.id,
      workDate: date,
      capturedAt: ts,
      occupiedSeats,
      totalSeats,
      revenueToday,
      source: "demo",
    });
    created.push(snap);
  }
  return created;
}

export async function ingestKioskWebhook(
  repo: OpsRepository,
  input: unknown,
  apiKeyHeader: string | null,
  now: Date,
): Promise<{ snapshot: KioskSnapshot; store: Store; occupancyRate: number }> {
  const storedKey = await repo.getSetting("kiosk_api_key");
  if (storedKey && storedKey.length > 0 && apiKeyHeader !== storedKey) {
    throw new ApiError(401, "UNAUTHORIZED", "x-api-key 헤더가 설정된 API 키와 일치하지 않습니다.");
  }
  const body = asRecord(input);

  let store: Store | null = null;
  if (typeof body.store_code === "string" && body.store_code.trim()) {
    store = await repo.getStoreByCode(body.store_code.trim());
  } else if (typeof body.store_id === "number" || (typeof body.store_id === "string" && body.store_id.trim())) {
    store = await repo.getStore(parseId(String(body.store_id), "store_id"));
  } else {
    throw new ApiError(400, "INVALID_FIELD", "store_code 또는 store_id 가 필요합니다.");
  }
  if (!store) throw new ApiError(404, "STORE_NOT_FOUND", "해당 매장을 찾을 수 없습니다.");

  const totalSeats = body.total_seats !== undefined ? requireInt(body.total_seats, "total_seats", 1, 10_000) : store.totalSeats;
  const occupiedSeats = requireInt(body.occupied_seats, "occupied_seats", 0, totalSeats);
  const revenueToday = body.revenue_today !== undefined ? requireInt(body.revenue_today, "revenue_today", 0) : 0;

  let capturedAt = now.toISOString();
  if (body.captured_at !== undefined && body.captured_at !== null && body.captured_at !== "") {
    if (typeof body.captured_at !== "string") {
      throw new ApiError(400, "INVALID_FIELD", "captured_at 은 ISO 문자열이어야 합니다.");
    }
    const parsed = new Date(body.captured_at);
    if (Number.isNaN(parsed.getTime())) throw new ApiError(400, "INVALID_FIELD", "captured_at 형식이 올바르지 않습니다.");
    capturedAt = parsed.toISOString();
  }

  const snapshot = await repo.insertSnapshot({
    storeId: store.id,
    workDate: kstDateKey(capturedAt),
    capturedAt,
    occupiedSeats,
    totalSeats,
    revenueToday,
    source: "webhook",
  });
  const occupancyRate = totalSeats > 0 ? Math.round((occupiedSeats / totalSeats) * 100) : 0;
  return { snapshot, store, occupancyRate };
}

export async function ingestKakaoWebhook(
  repo: OpsRepository,
  input: unknown,
  tokenHeader: string | null,
  now: Date,
): Promise<{ complaint: Complaint; autoReply: AutoReplyResult }> {
  const storedToken = await repo.getSetting("kakao_webhook_token");
  if (storedToken && storedToken.length > 0 && tokenHeader !== storedToken) {
    throw new ApiError(401, "UNAUTHORIZED", "x-webhook-token 헤더가 설정된 토큰과 일치하지 않습니다.");
  }
  const body = asRecord(input);
  if (typeof body.store_id !== "number" && !(typeof body.store_id === "string" && body.store_id.trim())) {
    if (typeof body.store_code === "string" && body.store_code.trim()) {
      const store = await repo.getStoreByCode(body.store_code.trim());
      if (!store) throw new ApiError(404, "STORE_NOT_FOUND", "해당 매장을 찾을 수 없습니다.");
      body.store_id = store.id;
    }
  }
  return createComplaint(repo, body, now, "kakao-webhook");
}

// ── 연동 설정 ───────────────────────────────────────────────────────

export async function updateStoreIntegration(
  repo: OpsRepository,
  storeId: number,
  input: unknown,
): Promise<Store> {
  const body = asRecord(input);
  const store = await repo.getStore(storeId);
  if (!store) throw new ApiError(404, "STORE_NOT_FOUND", "매장을 찾을 수 없습니다.");
  const patch: Parameters<OpsRepository["updateStore"]>[1] = {};
  if (body.kiosk_mode !== undefined) {
    if (body.kiosk_mode !== "demo" && body.kiosk_mode !== "webhook") {
      throw new ApiError(400, "INVALID_FIELD", "kiosk_mode 는 demo 또는 webhook 이어야 합니다.");
    }
    patch.kioskMode = body.kiosk_mode;
  }
  if (body.webhook_url !== undefined) {
    if (body.webhook_url === null || body.webhook_url === "") {
      patch.webhookUrl = null;
    } else if (typeof body.webhook_url === "string") {
      const url = body.webhook_url.trim();
      if (url.length > 300) throw new ApiError(400, "INVALID_FIELD", "webhook_url 이 너무 깁니다.");
      if (url && !/^https?:\/\//i.test(url)) {
        throw new ApiError(400, "INVALID_FIELD", "webhook_url 은 http:// 또는 https:// 로 시작해야 합니다.");
      }
      patch.webhookUrl = url || null;
    } else {
      throw new ApiError(400, "INVALID_FIELD", "webhook_url 은 문자열이어야 합니다.");
    }
  }
  const updated = await repo.updateStore(storeId, patch);
  if (!updated) throw new ApiError(404, "STORE_NOT_FOUND", "매장을 찾을 수 없습니다.");
  return updated;
}

export async function updateIntegrationSettings(
  repo: OpsRepository,
  input: unknown,
  now: Date,
): Promise<SettingsView> {
  const body = asRecord(input);
  const ts = now.toISOString();
  const fields: Array<[string, string]> = [
    ["kiosk_api_key", "kiosk_api_key"],
    ["webhook_token", "kakao_webhook_token"], // 카카오 웹훅 토큰 별칭
    ["kakao_webhook_token", "kakao_webhook_token"],
  ] as Array<[string, string]>;
  for (const [field, settingKey] of fields) {
    if (body[field] === undefined) continue;
    if (body[field] === null || body[field] === "") {
      await repo.deleteSetting(settingKey);
      continue;
    }
    if (typeof body[field] !== "string") throw new ApiError(400, "INVALID_FIELD", `${field} 은 문자열이어야 합니다.`);
    const value = (body[field] as string).trim();
    if (value.length > 200) throw new ApiError(400, "INVALID_FIELD", `${field} 이 너무 깁니다.`);
    if (value.length === 0) await repo.deleteSetting(settingKey);
    else await repo.setSetting(settingKey, value, ts);
  }
  return getSettingsView(repo);
}

export async function testKioskIntegration(
  repo: OpsRepository,
  storeId: number,
  origin: string,
  now: Date,
): Promise<KioskTestResult> {
  const store = await repo.getStore(storeId);
  if (!store) throw new ApiError(404, "STORE_NOT_FOUND", "매장을 찾을 수 없습니다.");
  const settings = await getSettingsView(repo);
  const endpoint = `${origin.replace(/\/$/, "")}${settings.kioskWebhookPath}`;
  const checkedAt = now.toISOString();

  if (store.kioskMode === "demo") {
    return {
      ok: true,
      mode: "demo",
      message: "데모 시뮬레이터 모드로 정상 동작 중입니다. '데모 동기화'로 가상 좌석 데이터를 갱신할 수 있어요.",
      checkedAt,
      endpoint,
    };
  }

  if (!store.webhookUrl) {
    return {
      ok: false, mode: "webhook", checkedAt, endpoint,
      message: "웹훅 URL이 비어 있습니다. 밀리언즈·키오스크가 호출할 주소를 입력해 저장하세요.",
    };
  }
  if (!/^https?:\/\//i.test(store.webhookUrl)) {
    return { ok: false, mode: "webhook", checkedAt, endpoint, message: "웹훅 URL 형식이 올바르지 않습니다." };
  }
  if (!settings.hasKioskApiKey) {
    return {
      ok: false, mode: "webhook", checkedAt, endpoint,
      message: "API 키가 설정되지 않았습니다. 연동 설정에서 API 키를 저장하면 x-api-key 인증으로 수신합니다.",
    };
  }

  // 실제 웹훅 경로와 같은 서비스 함수로 테스트 핑 1건을 보내 인증·검증·저장까지 확인한다.
  const date = kstDateKey(now);
  const latest = latestSnapshotFor(await repo.listSnapshots(date), store.id);
  const apiKey = await repo.getSetting("kiosk_api_key");
  try {
    await ingestKioskWebhook(
      repo,
      {
        store_code: store.code,
        occupied_seats: latest?.occupiedSeats ?? 0,
        total_seats: latest?.totalSeats ?? store.totalSeats,
        revenue_today: latest?.revenueToday ?? 0,
      },
      apiKey,
      now,
    );
  } catch (err) {
    const message = err instanceof ApiError ? err.message : "테스트 핑 처리 중 오류가 발생했습니다.";
    return { ok: false, mode: "webhook", checkedAt, endpoint, message };
  }
  return {
    ok: true,
    mode: "webhook",
    message: `웹훅 수신 테스트 성공 · 테스트 핑 1건이 기록되었습니다. (${settings.kioskWebhookPath}, x-api-key 인증)`,
    checkedAt,
    endpoint,
  };
}

// 라벨 재수출(라우터/테스트 편의)
export { ATTENDANCE_STATUS_LABEL };
