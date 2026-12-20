// 프론트엔드(src)와 Worker(worker)가 함께 쓰는 도메인 타입.

export type StaffRole = "manager" | "cleaner";
export type AttendanceStatus = "present" | "late" | "absent" | "off";
export type CleaningStatus = "pending" | "in_progress" | "done";
export type ComplaintCategory = "noise" | "hvac" | "payment" | "facility" | "wifi" | "other";
export type ComplaintStatus = "received" | "auto_replied" | "resolved";
export type KioskMode = "demo" | "webhook";
export type KioskSource = "demo" | "webhook";
export type TimelineFilter = "attendance" | "complaint" | "kiosk";

export interface CleaningAreas {
  reading: boolean;
  lounge: boolean;
  restroom: boolean;
  recycling: boolean;
}

export interface Store {
  id: number;
  code: string;
  name: string;
  shortName: string;
  address: string;
  totalSeats: number;
  openHours: string;
  kioskMode: KioskMode;
  webhookUrl: string | null;
  sortOrder: number;
  createdAt: string;
}

export interface Attendance {
  id: number;
  storeId: number;
  workDate: string;
  role: StaffRole;
  name: string;
  phone: string | null;
  status: AttendanceStatus;
  checkInAt: string | null;
  checkOutAt: string | null;
  note: string | null;
  updatedAt: string;
}

export interface CleaningLog {
  id: number;
  storeId: number;
  workDate: string;
  status: CleaningStatus;
  areas: CleaningAreas;
  assignee: string | null;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
}

export interface Complaint {
  id: number;
  storeId: number;
  workDate: string;
  channel: string;
  nickname: string;
  category: ComplaintCategory;
  message: string;
  status: ComplaintStatus;
  replyText: string | null;
  templateId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface KakaoTemplate {
  id: number;
  title: string;
  keywords: string[];
  category: ComplaintCategory;
  template: string;
  enabled: boolean;
  updatedAt: string;
}

export interface KioskSnapshot {
  id: number;
  storeId: number;
  workDate: string;
  capturedAt: string;
  occupiedSeats: number;
  totalSeats: number;
  revenueToday: number;
  source: KioskSource;
}

export interface KakaoMessage {
  id: number;
  storeId: number;
  workDate: string;
  complaintId: number | null;
  nickname: string;
  body: string;
  kind: "auto" | "manual";
  templateId: number | null;
  sentAt: string;
}

export interface StoreSummary {
  store: Store;
  occupiedSeats: number;
  totalSeats: number;
  occupancyRate: number;
  revenueToday: number;
  lastSyncAt: string | null;
  lastSyncSource: KioskSource | null;
  manager: Attendance | null;
  cleaner: Attendance | null;
  cleaning: CleaningLog;
  openComplaints: number;
  totalComplaints: number;
  staffScheduled: number;
  staffPresent: number;
  staffAbsent: number;
  alert: boolean;
  alertReasons: string[];
}

export interface KpiSummary {
  storeCount: number;
  staffPresent: number;
  staffScheduled: number;
  staffAbsent: number;
  staffLate: number;
  cleaningDone: number;
  cleaningTotal: number;
  cleaningRate: number;
  occupiedSeats: number;
  totalSeats: number;
  occupancyRate: number;
  openComplaints: number;
  autoRepliesToday: number;
  manualRepliesToday: number;
  revenueToday: number;
  alertStoreCount: number;
}

export interface TimelineEvent {
  id: string;
  at: string;
  kind: "kiosk" | "attendance" | "cleaning" | "complaint" | "kakao";
  filter: TimelineFilter;
  storeId: number | null;
  storeName: string | null;
  title: string;
  detail: string | null;
  badge: string;
  tone: "ok" | "warn" | "danger" | "info" | "neutral";
}

export interface SettingsView {
  hasKioskApiKey: boolean;
  kioskApiKeyHint: string | null;
  hasKakaoToken: boolean;
  kakaoTokenHint: string | null;
  kioskWebhookPath: string;
  kakaoWebhookPath: string;
}

export interface Overview {
  today: string;
  generatedAt: string;
  storage: "d1" | "memory";
  kpi: KpiSummary;
  stores: StoreSummary[];
  complaints: Complaint[];
  templates: KakaoTemplate[];
  messages: KakaoMessage[];
  timeline: TimelineEvent[];
  settings: SettingsView;
}

export interface AutoReplyResult {
  sent: boolean;
  text: string | null;
  templateId: number | null;
  templateTitle: string | null;
  messageId: number | null;
}

export interface KioskTestResult {
  ok: boolean;
  mode: KioskMode;
  message: string;
  checkedAt: string;
  endpoint: string;
}

export interface ApiErrorBody {
  error: string;
  message: string;
}

// ── 라벨/표시용 상수 ────────────────────────────────────────────────

export const ROLE_LABEL: Record<StaffRole, string> = {
  manager: "총무",
  cleaner: "총무 아주머니",
};

export const ATTENDANCE_STATUS_LABEL: Record<AttendanceStatus, string> = {
  present: "출근",
  late: "지각",
  absent: "결근",
  off: "휴무",
};

export const CLEANING_STATUS_LABEL: Record<CleaningStatus, string> = {
  pending: "미시작",
  in_progress: "진행중",
  done: "완료",
};

export const CATEGORY_LABEL: Record<ComplaintCategory, string> = {
  noise: "소음",
  hvac: "냉난방",
  payment: "결제",
  facility: "시설",
  wifi: "와이파이",
  other: "기타",
};

export const COMPLAINT_STATUS_LABEL: Record<ComplaintStatus, string> = {
  received: "접수",
  auto_replied: "자동응답",
  resolved: "처리완료",
};

export const CLEANING_AREA_LABEL: Record<keyof CleaningAreas, string> = {
  reading: "열람실",
  lounge: "휴게실",
  restroom: "화장실",
  recycling: "분리수거",
};

export const KIOSK_MODE_LABEL: Record<KioskMode, string> = {
  demo: "데모 시뮬레이터",
  webhook: "실제 웹훅",
};
