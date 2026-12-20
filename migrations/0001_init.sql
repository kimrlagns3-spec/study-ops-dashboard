-- 스카이지(StudyEasy Ops) — 스터디카페 다점포 운영 대시보드 초기 스키마 (Cloudflare D1 / SQLite)
-- 모든 시각 컬럼은 UTC ISO-8601 문자열, work_date 는 KST 기준 YYYY-MM-DD 입니다.

CREATE TABLE IF NOT EXISTS stores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  total_seats INTEGER NOT NULL DEFAULT 0,
  open_hours TEXT NOT NULL DEFAULT '24시간',
  kiosk_mode TEXT NOT NULL DEFAULT 'demo' CHECK (kiosk_mode IN ('demo', 'webhook')),
  webhook_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS staff_attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('manager', 'cleaner')),
  name TEXT NOT NULL,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'off' CHECK (status IN ('present', 'late', 'absent', 'off')),
  check_in_at TEXT,
  check_out_at TEXT,
  note TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (store_id, work_date, role, name)
);

CREATE TABLE IF NOT EXISTS cleaning_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'done')),
  area_reading INTEGER NOT NULL DEFAULT 0,
  area_lounge INTEGER NOT NULL DEFAULT 0,
  area_restroom INTEGER NOT NULL DEFAULT 0,
  area_recycling INTEGER NOT NULL DEFAULT 0,
  assignee TEXT,
  started_at TEXT,
  completed_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (store_id, work_date)
);

CREATE TABLE IF NOT EXISTS complaints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'kakao',
  nickname TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('noise', 'hvac', 'payment', 'facility', 'wifi', 'other')),
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'auto_replied', 'resolved')),
  reply_text TEXT,
  template_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kakao_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  keywords TEXT NOT NULL DEFAULT '[]', -- JSON 문자열 배열
  category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('noise', 'hvac', 'payment', 'facility', 'wifi', 'other')),
  template TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kiosk_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  occupied_seats INTEGER NOT NULL,
  total_seats INTEGER NOT NULL,
  revenue_today INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'demo' CHECK (source IN ('demo', 'webhook'))
);

-- 자동/수동 카톡 답장 발송 로그 (대시보드 '발송 로그')
CREATE TABLE IF NOT EXISTS kakao_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  work_date TEXT NOT NULL,
  complaint_id INTEGER,
  nickname TEXT NOT NULL,
  body TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'auto' CHECK (kind IN ('auto', 'manual')),
  template_id INTEGER,
  sent_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS integration_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attendance_work_date ON staff_attendance (work_date, store_id);
CREATE INDEX IF NOT EXISTS idx_cleaning_work_date ON cleaning_logs (work_date, store_id);
CREATE INDEX IF NOT EXISTS idx_complaints_work_date ON complaints (work_date, created_at);
CREATE INDEX IF NOT EXISTS idx_snapshots_work_date ON kiosk_snapshots (work_date, store_id, captured_at);
CREATE INDEX IF NOT EXISTS idx_kakao_messages_work_date ON kakao_messages (work_date, sent_at);
