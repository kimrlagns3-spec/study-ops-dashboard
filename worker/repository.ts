// 저장소 추상화: Cloudflare D1(D1OpsRepository)과 인메모리 폴백(MemoryOpsRepository).
// 서비스 계층은 OpsRepository 인터페이스에만 의존하므로 D1 미연결 환경에서도 시드 데이터로 동작한다.
import type {
  Attendance,
  AttendanceStatus,
  CleaningAreas,
  CleaningLog,
  CleaningStatus,
  Complaint,
  ComplaintCategory,
  ComplaintStatus,
  KakaoMessage,
  KakaoTemplate,
  KioskMode,
  KioskSnapshot,
  Store,
} from "../shared/types";

export interface SeedData {
  stores: Store[];
  attendance: Attendance[];
  cleaning: CleaningLog[];
  templates: KakaoTemplate[];
  complaints: Complaint[];
  snapshots: KioskSnapshot[];
  messages: KakaoMessage[];
  settings: Array<{ key: string; value: string }>;
}

export type AttendancePatch = Partial<
  Pick<Attendance, "status" | "checkInAt" | "checkOutAt" | "note" | "updatedAt">
>;
export type CleaningPatch = Partial<
  Pick<CleaningLog, "status" | "areas" | "assignee" | "startedAt" | "completedAt" | "updatedAt">
>;
export type ComplaintPatch = Partial<
  Pick<Complaint, "status" | "replyText" | "templateId" | "category" | "updatedAt">
>;
export type TemplatePatch = Partial<
  Pick<KakaoTemplate, "title" | "keywords" | "category" | "template" | "enabled" | "updatedAt">
>;
export type StorePatch = Partial<Pick<Store, "kioskMode" | "webhookUrl">>;

export interface OpsRepository {
  listStores(): Promise<Store[]>;
  getStore(id: number): Promise<Store | null>;
  getStoreByCode(code: string): Promise<Store | null>;
  updateStore(id: number, patch: StorePatch): Promise<Store | null>;

  listAttendance(date: string): Promise<Attendance[]>;
  getAttendance(id: number): Promise<Attendance | null>;
  insertAttendance(row: Omit<Attendance, "id">): Promise<Attendance>;
  updateAttendance(id: number, patch: AttendancePatch): Promise<Attendance | null>;
  latestAttendanceDateBefore(date: string): Promise<string | null>;

  listCleaning(date: string): Promise<CleaningLog[]>;
  getCleaning(storeId: number, date: string): Promise<CleaningLog | null>;
  insertCleaning(row: Omit<CleaningLog, "id">): Promise<CleaningLog>;
  updateCleaning(id: number, patch: CleaningPatch): Promise<CleaningLog | null>;

  listComplaints(date: string): Promise<Complaint[]>;
  getComplaint(id: number): Promise<Complaint | null>;
  insertComplaint(row: Omit<Complaint, "id">): Promise<Complaint>;
  updateComplaint(id: number, patch: ComplaintPatch): Promise<Complaint | null>;

  listTemplates(): Promise<KakaoTemplate[]>;
  getTemplate(id: number): Promise<KakaoTemplate | null>;
  updateTemplate(id: number, patch: TemplatePatch): Promise<KakaoTemplate | null>;

  listSnapshots(date: string): Promise<KioskSnapshot[]>;
  insertSnapshot(row: Omit<KioskSnapshot, "id">): Promise<KioskSnapshot>;

  listMessages(date: string): Promise<KakaoMessage[]>;
  insertMessage(row: Omit<KakaoMessage, "id">): Promise<KakaoMessage>;

  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string, updatedAt: string): Promise<void>;
  deleteSetting(key: string): Promise<void>;

  seedInitial(data: SeedData): Promise<void>;
}

// ──────────────────────────────────────────────────────────────────
// D1 구현
// ──────────────────────────────────────────────────────────────────

interface StoreRow {
  id: number;
  code: string;
  name: string;
  short_name: string;
  address: string;
  total_seats: number;
  open_hours: string;
  kiosk_mode: string;
  webhook_url: string | null;
  sort_order: number;
  created_at: string;
}
interface AttendanceRow {
  id: number;
  store_id: number;
  work_date: string;
  role: string;
  name: string;
  phone: string | null;
  status: string;
  check_in_at: string | null;
  check_out_at: string | null;
  note: string | null;
  updated_at: string;
}
interface CleaningRow {
  id: number;
  store_id: number;
  work_date: string;
  status: string;
  area_reading: number;
  area_lounge: number;
  area_restroom: number;
  area_recycling: number;
  assignee: string | null;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}
interface ComplaintRow {
  id: number;
  store_id: number;
  work_date: string;
  channel: string;
  nickname: string;
  category: string;
  message: string;
  status: string;
  reply_text: string | null;
  template_id: number | null;
  created_at: string;
  updated_at: string;
}
interface TemplateRow {
  id: number;
  title: string;
  keywords: string;
  category: string;
  template: string;
  enabled: number;
  updated_at: string;
}
interface SnapshotRow {
  id: number;
  store_id: number;
  work_date: string;
  captured_at: string;
  occupied_seats: number;
  total_seats: number;
  revenue_today: number;
  source: string;
}
interface MessageRow {
  id: number;
  store_id: number;
  work_date: string;
  complaint_id: number | null;
  nickname: string;
  body: string;
  kind: string;
  template_id: number | null;
  sent_at: string;
}

const mapStore = (r: StoreRow): Store => ({
  id: r.id,
  code: r.code,
  name: r.name,
  shortName: r.short_name,
  address: r.address,
  totalSeats: r.total_seats,
  openHours: r.open_hours,
  kioskMode: r.kiosk_mode === "webhook" ? "webhook" : "demo",
  webhookUrl: r.webhook_url,
  sortOrder: r.sort_order,
  createdAt: r.created_at,
});

const mapAttendance = (r: AttendanceRow): Attendance => ({
  id: r.id,
  storeId: r.store_id,
  workDate: r.work_date,
  role: r.role === "cleaner" ? "cleaner" : "manager",
  name: r.name,
  phone: r.phone,
  status: r.status as AttendanceStatus,
  checkInAt: r.check_in_at,
  checkOutAt: r.check_out_at,
  note: r.note,
  updatedAt: r.updated_at,
});

const mapCleaning = (r: CleaningRow): CleaningLog => ({
  id: r.id,
  storeId: r.store_id,
  workDate: r.work_date,
  status: r.status as CleaningStatus,
  areas: {
    reading: Boolean(r.area_reading),
    lounge: Boolean(r.area_lounge),
    restroom: Boolean(r.area_restroom),
    recycling: Boolean(r.area_recycling),
  },
  assignee: r.assignee,
  startedAt: r.started_at,
  completedAt: r.completed_at,
  updatedAt: r.updated_at,
});

const mapComplaint = (r: ComplaintRow): Complaint => ({
  id: r.id,
  storeId: r.store_id,
  workDate: r.work_date,
  channel: r.channel,
  nickname: r.nickname,
  category: r.category as ComplaintCategory,
  message: r.message,
  status: r.status as ComplaintStatus,
  replyText: r.reply_text,
  templateId: r.template_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function parseKeywords(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((k): k is string => typeof k === "string");
  } catch {
    /* 잘못된 JSON 은 빈 배열로 처리 */
  }
  return [];
}

const mapTemplate = (r: TemplateRow): KakaoTemplate => ({
  id: r.id,
  title: r.title,
  keywords: parseKeywords(r.keywords),
  category: r.category as ComplaintCategory,
  template: r.template,
  enabled: Boolean(r.enabled),
  updatedAt: r.updated_at,
});

const mapSnapshot = (r: SnapshotRow): KioskSnapshot => ({
  id: r.id,
  storeId: r.store_id,
  workDate: r.work_date,
  capturedAt: r.captured_at,
  occupiedSeats: r.occupied_seats,
  totalSeats: r.total_seats,
  revenueToday: r.revenue_today,
  source: r.source === "webhook" ? "webhook" : "demo",
});

const mapMessage = (r: MessageRow): KakaoMessage => ({
  id: r.id,
  storeId: r.store_id,
  workDate: r.work_date,
  complaintId: r.complaint_id,
  nickname: r.nickname,
  body: r.body,
  kind: r.kind === "manual" ? "manual" : "auto",
  templateId: r.template_id,
  sentAt: r.sent_at,
});

export class D1OpsRepository implements OpsRepository {
  constructor(private readonly db: D1Database) {}

  private all<T>(sql: string, ...params: unknown[]): Promise<T[]> {
    return this.db
      .prepare(sql)
      .bind(...params)
      .all<T>()
      .then((res) => res.results ?? []);
  }

  private async first<T>(sql: string, ...params: unknown[]): Promise<T | null> {
    return (await this.db.prepare(sql).bind(...params).first<T>()) ?? null;
  }

  private async run(sql: string, ...params: unknown[]): Promise<{ lastRowId: number; changes: number }> {
    const res = await this.db.prepare(sql).bind(...params).run();
    return {
      lastRowId: Number(res.meta?.last_row_id ?? 0),
      changes: Number(res.meta?.changes ?? 0),
    };
  }

  async listStores(): Promise<Store[]> {
    const rows = await this.all<StoreRow>("SELECT * FROM stores ORDER BY sort_order ASC, id ASC");
    return rows.map(mapStore);
  }

  async getStore(id: number): Promise<Store | null> {
    const row = await this.first<StoreRow>("SELECT * FROM stores WHERE id = ?", id);
    return row ? mapStore(row) : null;
  }

  async getStoreByCode(code: string): Promise<Store | null> {
    const row = await this.first<StoreRow>("SELECT * FROM stores WHERE code = ?", code);
    return row ? mapStore(row) : null;
  }

  async updateStore(id: number, patch: StorePatch): Promise<Store | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.kioskMode !== undefined) {
      sets.push("kiosk_mode = ?");
      params.push(patch.kioskMode);
    }
    if (patch.webhookUrl !== undefined) {
      sets.push("webhook_url = ?");
      params.push(patch.webhookUrl);
    }
    if (sets.length > 0) {
      await this.run(`UPDATE stores SET ${sets.join(", ")} WHERE id = ?`, ...params, id);
    }
    return this.getStore(id);
  }

  async listAttendance(date: string): Promise<Attendance[]> {
    const rows = await this.all<AttendanceRow>(
      `SELECT * FROM staff_attendance WHERE work_date = ?
       ORDER BY store_id ASC, CASE role WHEN 'manager' THEN 0 ELSE 1 END, id ASC`,
      date,
    );
    return rows.map(mapAttendance);
  }

  async getAttendance(id: number): Promise<Attendance | null> {
    const row = await this.first<AttendanceRow>("SELECT * FROM staff_attendance WHERE id = ?", id);
    return row ? mapAttendance(row) : null;
  }

  async insertAttendance(row: Omit<Attendance, "id">): Promise<Attendance> {
    const res = await this.run(
      `INSERT INTO staff_attendance
        (store_id, work_date, role, name, phone, status, check_in_at, check_out_at, note, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      row.storeId,
      row.workDate,
      row.role,
      row.name,
      row.phone,
      row.status,
      row.checkInAt,
      row.checkOutAt,
      row.note,
      row.updatedAt,
    );
    const created = await this.getAttendance(res.lastRowId);
    if (!created) throw new Error("attendance insert failed");
    return created;
  }

  async updateAttendance(id: number, patch: AttendancePatch): Promise<Attendance | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.status !== undefined) {
      sets.push("status = ?");
      params.push(patch.status);
    }
    if (patch.checkInAt !== undefined) {
      sets.push("check_in_at = ?");
      params.push(patch.checkInAt);
    }
    if (patch.checkOutAt !== undefined) {
      sets.push("check_out_at = ?");
      params.push(patch.checkOutAt);
    }
    if (patch.note !== undefined) {
      sets.push("note = ?");
      params.push(patch.note);
    }
    if (patch.updatedAt !== undefined) {
      sets.push("updated_at = ?");
      params.push(patch.updatedAt);
    }
    if (sets.length > 0) {
      await this.run(`UPDATE staff_attendance SET ${sets.join(", ")} WHERE id = ?`, ...params, id);
    }
    return this.getAttendance(id);
  }

  async latestAttendanceDateBefore(date: string): Promise<string | null> {
    const row = await this.first<{ d: string | null }>(
      "SELECT MAX(work_date) AS d FROM staff_attendance WHERE work_date < ?",
      date,
    );
    return row?.d ?? null;
  }

  async listCleaning(date: string): Promise<CleaningLog[]> {
    const rows = await this.all<CleaningRow>(
      "SELECT * FROM cleaning_logs WHERE work_date = ? ORDER BY store_id ASC",
      date,
    );
    return rows.map(mapCleaning);
  }

  async getCleaning(storeId: number, date: string): Promise<CleaningLog | null> {
    const row = await this.first<CleaningRow>(
      "SELECT * FROM cleaning_logs WHERE store_id = ? AND work_date = ?",
      storeId,
      date,
    );
    return row ? mapCleaning(row) : null;
  }

  async insertCleaning(row: Omit<CleaningLog, "id">): Promise<CleaningLog> {
    const res = await this.run(
      `INSERT INTO cleaning_logs
        (store_id, work_date, status, area_reading, area_lounge, area_restroom, area_recycling,
         assignee, started_at, completed_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      row.storeId,
      row.workDate,
      row.status,
      row.areas.reading ? 1 : 0,
      row.areas.lounge ? 1 : 0,
      row.areas.restroom ? 1 : 0,
      row.areas.recycling ? 1 : 0,
      row.assignee,
      row.startedAt,
      row.completedAt,
      row.updatedAt,
    );
    const created = await this.first<CleaningRow>("SELECT * FROM cleaning_logs WHERE id = ?", res.lastRowId);
    if (!created) throw new Error("cleaning insert failed");
    return mapCleaning(created);
  }

  async updateCleaning(id: number, patch: CleaningPatch): Promise<CleaningLog | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.status !== undefined) {
      sets.push("status = ?");
      params.push(patch.status);
    }
    if (patch.areas !== undefined) {
      sets.push("area_reading = ?", "area_lounge = ?", "area_restroom = ?", "area_recycling = ?");
      params.push(
        patch.areas.reading ? 1 : 0,
        patch.areas.lounge ? 1 : 0,
        patch.areas.restroom ? 1 : 0,
        patch.areas.recycling ? 1 : 0,
      );
    }
    if (patch.assignee !== undefined) {
      sets.push("assignee = ?");
      params.push(patch.assignee);
    }
    if (patch.startedAt !== undefined) {
      sets.push("started_at = ?");
      params.push(patch.startedAt);
    }
    if (patch.completedAt !== undefined) {
      sets.push("completed_at = ?");
      params.push(patch.completedAt);
    }
    if (patch.updatedAt !== undefined) {
      sets.push("updated_at = ?");
      params.push(patch.updatedAt);
    }
    if (sets.length > 0) {
      await this.run(`UPDATE cleaning_logs SET ${sets.join(", ")} WHERE id = ?`, ...params, id);
    }
    const row = await this.first<CleaningRow>("SELECT * FROM cleaning_logs WHERE id = ?", id);
    return row ? mapCleaning(row) : null;
  }

  async listComplaints(date: string): Promise<Complaint[]> {
    const rows = await this.all<ComplaintRow>(
      "SELECT * FROM complaints WHERE work_date = ? ORDER BY created_at DESC, id DESC",
      date,
    );
    return rows.map(mapComplaint);
  }

  async getComplaint(id: number): Promise<Complaint | null> {
    const row = await this.first<ComplaintRow>("SELECT * FROM complaints WHERE id = ?", id);
    return row ? mapComplaint(row) : null;
  }

  async insertComplaint(row: Omit<Complaint, "id">): Promise<Complaint> {
    const res = await this.run(
      `INSERT INTO complaints
        (store_id, work_date, channel, nickname, category, message, status, reply_text, template_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      row.storeId,
      row.workDate,
      row.channel,
      row.nickname,
      row.category,
      row.message,
      row.status,
      row.replyText,
      row.templateId,
      row.createdAt,
      row.updatedAt,
    );
    const created = await this.getComplaint(res.lastRowId);
    if (!created) throw new Error("complaint insert failed");
    return created;
  }

  async updateComplaint(id: number, patch: ComplaintPatch): Promise<Complaint | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.status !== undefined) {
      sets.push("status = ?");
      params.push(patch.status);
    }
    if (patch.replyText !== undefined) {
      sets.push("reply_text = ?");
      params.push(patch.replyText);
    }
    if (patch.templateId !== undefined) {
      sets.push("template_id = ?");
      params.push(patch.templateId);
    }
    if (patch.category !== undefined) {
      sets.push("category = ?");
      params.push(patch.category);
    }
    if (patch.updatedAt !== undefined) {
      sets.push("updated_at = ?");
      params.push(patch.updatedAt);
    }
    if (sets.length > 0) {
      await this.run(`UPDATE complaints SET ${sets.join(", ")} WHERE id = ?`, ...params, id);
    }
    return this.getComplaint(id);
  }

  async listTemplates(): Promise<KakaoTemplate[]> {
    const rows = await this.all<TemplateRow>("SELECT * FROM kakao_templates ORDER BY id ASC");
    return rows.map(mapTemplate);
  }

  async getTemplate(id: number): Promise<KakaoTemplate | null> {
    const row = await this.first<TemplateRow>("SELECT * FROM kakao_templates WHERE id = ?", id);
    return row ? mapTemplate(row) : null;
  }

  async updateTemplate(id: number, patch: TemplatePatch): Promise<KakaoTemplate | null> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.title !== undefined) {
      sets.push("title = ?");
      params.push(patch.title);
    }
    if (patch.keywords !== undefined) {
      sets.push("keywords = ?");
      params.push(JSON.stringify(patch.keywords));
    }
    if (patch.category !== undefined) {
      sets.push("category = ?");
      params.push(patch.category);
    }
    if (patch.template !== undefined) {
      sets.push("template = ?");
      params.push(patch.template);
    }
    if (patch.enabled !== undefined) {
      sets.push("enabled = ?");
      params.push(patch.enabled ? 1 : 0);
    }
    if (patch.updatedAt !== undefined) {
      sets.push("updated_at = ?");
      params.push(patch.updatedAt);
    }
    if (sets.length > 0) {
      await this.run(`UPDATE kakao_templates SET ${sets.join(", ")} WHERE id = ?`, ...params, id);
    }
    return this.getTemplate(id);
  }

  async listSnapshots(date: string): Promise<KioskSnapshot[]> {
    const rows = await this.all<SnapshotRow>(
      "SELECT * FROM kiosk_snapshots WHERE work_date = ? ORDER BY captured_at ASC, id ASC",
      date,
    );
    return rows.map(mapSnapshot);
  }

  async insertSnapshot(row: Omit<KioskSnapshot, "id">): Promise<KioskSnapshot> {
    const res = await this.run(
      `INSERT INTO kiosk_snapshots
        (store_id, work_date, captured_at, occupied_seats, total_seats, revenue_today, source)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      row.storeId,
      row.workDate,
      row.capturedAt,
      row.occupiedSeats,
      row.totalSeats,
      row.revenueToday,
      row.source,
    );
    const created = await this.first<SnapshotRow>("SELECT * FROM kiosk_snapshots WHERE id = ?", res.lastRowId);
    if (!created) throw new Error("snapshot insert failed");
    return mapSnapshot(created);
  }

  async listMessages(date: string): Promise<KakaoMessage[]> {
    const rows = await this.all<MessageRow>(
      "SELECT * FROM kakao_messages WHERE work_date = ? ORDER BY sent_at DESC, id DESC",
      date,
    );
    return rows.map(mapMessage);
  }

  async insertMessage(row: Omit<KakaoMessage, "id">): Promise<KakaoMessage> {
    const res = await this.run(
      `INSERT INTO kakao_messages
        (store_id, work_date, complaint_id, nickname, body, kind, template_id, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      row.storeId,
      row.workDate,
      row.complaintId,
      row.nickname,
      row.body,
      row.kind,
      row.templateId,
      row.sentAt,
    );
    const created = await this.first<MessageRow>("SELECT * FROM kakao_messages WHERE id = ?", res.lastRowId);
    if (!created) throw new Error("message insert failed");
    return mapMessage(created);
  }

  async getSetting(key: string): Promise<string | null> {
    const row = await this.first<{ value: string }>("SELECT value FROM integration_settings WHERE key = ?", key);
    return row ? row.value : null;
  }

  async setSetting(key: string, value: string, updatedAt: string): Promise<void> {
    await this.run(
      `INSERT INTO integration_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      key,
      value,
      updatedAt,
    );
  }

  async deleteSetting(key: string): Promise<void> {
    await this.run("DELETE FROM integration_settings WHERE key = ?", key);
  }

  async seedInitial(data: SeedData): Promise<void> {
    const statements: D1PreparedStatement[] = [];
    for (const s of data.stores) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO stores (id, code, name, short_name, address, total_seats, open_hours, kiosk_mode, webhook_url, sort_order, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            s.id,
            s.code,
            s.name,
            s.shortName,
            s.address,
            s.totalSeats,
            s.openHours,
            s.kioskMode,
            s.webhookUrl,
            s.sortOrder,
            s.createdAt,
          ),
      );
    }
    for (const a of data.attendance) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO staff_attendance (id, store_id, work_date, role, name, phone, status, check_in_at, check_out_at, note, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(a.id, a.storeId, a.workDate, a.role, a.name, a.phone, a.status, a.checkInAt, a.checkOutAt, a.note, a.updatedAt),
      );
    }
    for (const c of data.cleaning) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO cleaning_logs (id, store_id, work_date, status, area_reading, area_lounge, area_restroom, area_recycling, assignee, started_at, completed_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            c.id,
            c.storeId,
            c.workDate,
            c.status,
            c.areas.reading ? 1 : 0,
            c.areas.lounge ? 1 : 0,
            c.areas.restroom ? 1 : 0,
            c.areas.recycling ? 1 : 0,
            c.assignee,
            c.startedAt,
            c.completedAt,
            c.updatedAt,
          ),
      );
    }
    for (const t of data.templates) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO kakao_templates (id, title, keywords, category, template, enabled, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(t.id, t.title, JSON.stringify(t.keywords), t.category, t.template, t.enabled ? 1 : 0, t.updatedAt),
      );
    }
    for (const c of data.complaints) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO complaints (id, store_id, work_date, channel, nickname, category, message, status, reply_text, template_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            c.id,
            c.storeId,
            c.workDate,
            c.channel,
            c.nickname,
            c.category,
            c.message,
            c.status,
            c.replyText,
            c.templateId,
            c.createdAt,
            c.updatedAt,
          ),
      );
    }
    for (const s of data.snapshots) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO kiosk_snapshots (id, store_id, work_date, captured_at, occupied_seats, total_seats, revenue_today, source)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(s.id, s.storeId, s.workDate, s.capturedAt, s.occupiedSeats, s.totalSeats, s.revenueToday, s.source),
      );
    }
    for (const m of data.messages) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO kakao_messages (id, store_id, work_date, complaint_id, nickname, body, kind, template_id, sent_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(m.id, m.storeId, m.workDate, m.complaintId, m.nickname, m.body, m.kind, m.templateId, m.sentAt),
      );
    }
    for (const s of data.settings) {
      statements.push(
        this.db
          .prepare("INSERT INTO integration_settings (key, value, updated_at) VALUES (?, ?, ?)")
          .bind(s.key, s.value, new Date().toISOString()),
      );
    }
    if (statements.length > 0) await this.db.batch(statements);
  }
}

// ──────────────────────────────────────────────────────────────────
// 인메모리 구현 (D1 미연결 시 폴백 + 단위 테스트용)
// ──────────────────────────────────────────────────────────────────

export class MemoryOpsRepository implements OpsRepository {
  private stores: Store[] = [];
  private attendance: Attendance[] = [];
  private cleaning: CleaningLog[] = [];
  private complaints: Complaint[] = [];
  private templates: KakaoTemplate[] = [];
  private snapshots: KioskSnapshot[] = [];
  private messages: KakaoMessage[] = [];
  private settings = new Map<string, string>();

  private nextId(rows: Array<{ id: number }>): number {
    return rows.reduce((max, row) => Math.max(max, row.id), 0) + 1;
  }

  private clone<T>(value: T): T {
    return structuredClone(value);
  }

  async listStores(): Promise<Store[]> {
    return this.clone([...this.stores].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id));
  }

  async getStore(id: number): Promise<Store | null> {
    const found = this.stores.find((s) => s.id === id);
    return found ? this.clone(found) : null;
  }

  async getStoreByCode(code: string): Promise<Store | null> {
    const found = this.stores.find((s) => s.code === code);
    return found ? this.clone(found) : null;
  }

  async updateStore(id: number, patch: StorePatch): Promise<Store | null> {
    const store = this.stores.find((s) => s.id === id);
    if (!store) return null;
    if (patch.kioskMode !== undefined) store.kioskMode = patch.kioskMode;
    if (patch.webhookUrl !== undefined) store.webhookUrl = patch.webhookUrl;
    return this.clone(store);
  }

  async listAttendance(date: string): Promise<Attendance[]> {
    const roleOrder = { manager: 0, cleaner: 1 } as const;
    return this.clone(
      this.attendance
        .filter((a) => a.workDate === date)
        .sort((a, b) => a.storeId - b.storeId || roleOrder[a.role] - roleOrder[b.role] || a.id - b.id),
    );
  }

  async getAttendance(id: number): Promise<Attendance | null> {
    const found = this.attendance.find((a) => a.id === id);
    return found ? this.clone(found) : null;
  }

  async insertAttendance(row: Omit<Attendance, "id">): Promise<Attendance> {
    const created: Attendance = { ...this.clone(row), id: this.nextId(this.attendance) };
    this.attendance.push(created);
    return this.clone(created);
  }

  async updateAttendance(id: number, patch: AttendancePatch): Promise<Attendance | null> {
    const row = this.attendance.find((a) => a.id === id);
    if (!row) return null;
    Object.assign(row, this.clone(patch));
    return this.clone(row);
  }

  async latestAttendanceDateBefore(date: string): Promise<string | null> {
    const dates = this.attendance.map((a) => a.workDate).filter((d) => d < date);
    if (dates.length === 0) return null;
    return dates.sort().at(-1) ?? null;
  }

  async listCleaning(date: string): Promise<CleaningLog[]> {
    return this.clone(this.cleaning.filter((c) => c.workDate === date).sort((a, b) => a.storeId - b.storeId));
  }

  async getCleaning(storeId: number, date: string): Promise<CleaningLog | null> {
    const found = this.cleaning.find((c) => c.storeId === storeId && c.workDate === date);
    return found ? this.clone(found) : null;
  }

  async insertCleaning(row: Omit<CleaningLog, "id">): Promise<CleaningLog> {
    const created: CleaningLog = { ...this.clone(row), id: this.nextId(this.cleaning) };
    this.cleaning.push(created);
    return this.clone(created);
  }

  async updateCleaning(id: number, patch: CleaningPatch): Promise<CleaningLog | null> {
    const row = this.cleaning.find((c) => c.id === id);
    if (!row) return null;
    const copied = this.clone(patch);
    if (copied.areas) row.areas = { ...row.areas, ...copied.areas };
    if (copied.status !== undefined) row.status = copied.status;
    if (copied.assignee !== undefined) row.assignee = copied.assignee;
    if (copied.startedAt !== undefined) row.startedAt = copied.startedAt;
    if (copied.completedAt !== undefined) row.completedAt = copied.completedAt;
    if (copied.updatedAt !== undefined) row.updatedAt = copied.updatedAt;
    return this.clone(row);
  }

  async listComplaints(date: string): Promise<Complaint[]> {
    return this.clone(
      this.complaints
        .filter((c) => c.workDate === date)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.id - a.id)),
    );
  }

  async getComplaint(id: number): Promise<Complaint | null> {
    const found = this.complaints.find((c) => c.id === id);
    return found ? this.clone(found) : null;
  }

  async insertComplaint(row: Omit<Complaint, "id">): Promise<Complaint> {
    const created: Complaint = { ...this.clone(row), id: this.nextId(this.complaints) };
    this.complaints.push(created);
    return this.clone(created);
  }

  async updateComplaint(id: number, patch: ComplaintPatch): Promise<Complaint | null> {
    const row = this.complaints.find((c) => c.id === id);
    if (!row) return null;
    Object.assign(row, this.clone(patch));
    return this.clone(row);
  }

  async listTemplates(): Promise<KakaoTemplate[]> {
    return this.clone([...this.templates].sort((a, b) => a.id - b.id));
  }

  async getTemplate(id: number): Promise<KakaoTemplate | null> {
    const found = this.templates.find((t) => t.id === id);
    return found ? this.clone(found) : null;
  }

  async updateTemplate(id: number, patch: TemplatePatch): Promise<KakaoTemplate | null> {
    const row = this.templates.find((t) => t.id === id);
    if (!row) return null;
    Object.assign(row, this.clone(patch));
    return this.clone(row);
  }

  async listSnapshots(date: string): Promise<KioskSnapshot[]> {
    return this.clone(
      this.snapshots
        .filter((s) => s.workDate === date)
        .sort((a, b) =>
          a.capturedAt < b.capturedAt ? -1 : a.capturedAt > b.capturedAt ? 1 : a.id - b.id,
        ),
    );
  }

  async insertSnapshot(row: Omit<KioskSnapshot, "id">): Promise<KioskSnapshot> {
    const created: KioskSnapshot = { ...this.clone(row), id: this.nextId(this.snapshots) };
    this.snapshots.push(created);
    return this.clone(created);
  }

  async listMessages(date: string): Promise<KakaoMessage[]> {
    return this.clone(
      this.messages
        .filter((m) => m.workDate === date)
        .sort((a, b) => (a.sentAt < b.sentAt ? 1 : a.sentAt > b.sentAt ? -1 : b.id - a.id)),
    );
  }

  async insertMessage(row: Omit<KakaoMessage, "id">): Promise<KakaoMessage> {
    const created: KakaoMessage = { ...this.clone(row), id: this.nextId(this.messages) };
    this.messages.push(created);
    return this.clone(created);
  }

  async getSetting(key: string): Promise<string | null> {
    return this.settings.get(key) ?? null;
  }

  async setSetting(key: string, value: string, _updatedAt: string): Promise<void> {
    this.settings.set(key, value);
  }

  async deleteSetting(key: string): Promise<void> {
    this.settings.delete(key);
  }

  async seedInitial(data: SeedData): Promise<void> {
    this.stores = this.clone(data.stores);
    this.attendance = this.clone(data.attendance);
    this.cleaning = this.clone(data.cleaning);
    this.templates = this.clone(data.templates);
    this.complaints = this.clone(data.complaints);
    this.snapshots = this.clone(data.snapshots);
    this.messages = this.clone(data.messages);
    this.settings = new Map(data.settings.map((s) => [s.key, s.value]));
  }
}
