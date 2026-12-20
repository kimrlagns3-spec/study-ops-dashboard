# 스카이지 · StudyEasy Ops — 스터디카페 다점포 운영 대시보드 (초안)

여러 스터디카페 매장을 운영할 때 **인력(출퇴근)·청소·민원·키오스크 현황**을 한눈에 관리하는 운영 대시보드입니다.
UI 는 `stockeasy.intellio.kr` 스타일(순백 배경, 얇은 보더, 절제된 상태 컬러, 모바일 퍼스트 + 데스크톱 반응형 그리드)을 참고했고,
Cloudflare **Workers + Static Assets + D1** 위에서 동작합니다.

> ⚠️ 현재 화면의 매장 4곳(`비허밍 첨단점`, `미르 금호점`, `공부인 첨단점`, `명작 임동점`)은 훈님이 검토·임장 중인 실제 매장명을 예시로 빌린
> **데모 데이터**입니다. 인력 이름·출결·좌석·매출·민원·로그 수치는 모두 화면 확인용 가상 값입니다.

---

## 1. 주요 기능

| 영역 | 내용 |
| --- | --- |
| 상단 헤더 | 메뉴 내비게이션, 매장·직원·민원 검색, 확인 필요 알림 팝오버, 연동 설정 바로가기 |
| 티커 바 | `전체 / 주의매장` 필터 + `운영 매장 4개 · 출근 6/7 · 청소 3/4 · 미처리 민원 2건` 실시간 요약 |
| 2단 KPI 카드 | 좌측 **출퇴근·청소**(정상 출근 6/7명, 결근 1, 청소 완료 3/4 매장 75%) / 우측 **키오스크·민원**(좌석 가동률 61%, 미처리 민원 2건, 오늘 자동 카톡 4건, 당일 매출) |
| 오늘의 운영 상태 바 | 06:00~24:00 운영 시간 기준 현재 시각 마커 + 시간대별 상태 문구(`오전 청소 점검 시간 · 결근 1건 확인 필요 …`) |
| 매장별 핵심 카드 | 가로 스크롤(모바일) 4장 — 순번·매장명·가동률·좌석·출근/청소/민원 배지, 클릭 시 해당 매장으로 필터 |
| 오늘의 타임라인 | `전체 / 출퇴근·청소 / 민원·카톡 / 키오스크` 필터 필, 키오스크 동기화·출근·결근·청소 완료·민원 접수·자동 카톡 발송 피드, 더보기 |
| 탭 1 — 매장별 현황 | 매장별 좌석 가동률·당일 매출·담당 총무/총무 아주머니·청소 상태·최근 동기화·연동 모드(데모 시뮬레이터 vs 실제 웹훅). **연동 설정 패널**(웹훅 주소·API 키·카카오 토큰 저장, 매장별 모드/URL 저장, 연결 테스트, 데모 동기화) |
| 탭 2 — 출퇴근·청소 관리 | 매장별 총무·총무 아주머니 카드, `출근 / 지각 / 결근 / 휴무` 원클릭 변경(출근 시각 기록), 청소 상태 `미시작 / 진행중 / 완료` + 구역 체크리스트(열람실·휴게실·화장실·분리수거), 결근·미청소 시 **대체 알림 배지** |
| 탭 3 — 민원·카톡 자동화 | 카카오톡 민원 피드(닉네임·매장·카테고리·내용·상태), `테스트 민원 접수`, 키워드별 자동 응답 템플릿 편집 + ON/OFF 토글, 민원 즉시 카톡 답장(시뮬레이션)·처리 완료, 발송 로그 |

## 2. 기술 구성

- **프론트엔드**: React 19 + TypeScript + Vite 8 (단일 SPA, 자체 작성 CSS — 외부 UI 라이브러리 없음)
- **백엔드**: Cloudflare Worker 표준 `fetch` 핸들러 + 소형 정규식 라우터 (`worker/api.ts`)
- **데이터베이스**: Cloudflare D1 (SQLite) — `migrations/0001_init.sql`
  - `stores`, `staff_attendance`, `cleaning_logs`, `complaints`, `kakao_templates`, `kiosk_snapshots`, `integration_settings`
  - 추가: `kakao_messages`(자동/수동 카톡 발송 로그)
- **저장소 폴백**: `worker/repository.ts` 의 `OpsRepository` 인터페이스 아래
  - `D1OpsRepository` (D1 SQL) 과 `MemoryOpsRepository` (인메모리 시드) 를 구현.
  - D1 바인딩이 없거나 스키마가 없으면(`stores` 테이블 부재) 자동으로 인메모리 시드로 동작해 화면이 즉시 뜹니다.
    (`wrangler.jsonc` 의 `ALLOW_MEMORY_FALLBACK` 변수로 비활성화 가능)
  - 첫 요청 시 오늘 날짜(KST) 기준으로 시드되고, 날이 바뀌면 직전 근무일 명단을 복사해 오늘 출퇴근 행(`휴무`)과 청소 행(`미시작`)을 만듭니다.

### 디렉터리

```
studycafe-ops-dashboard/
├─ index.html                 Vite 진입 HTML
├─ src/                       React 프론트엔드
│  ├─ App.tsx                 상태·탭·API 호출 오케스트레이션
│  ├─ api.ts                  타입드 fetch 클라이언트
│  ├─ icons.tsx               인라인 SVG 아이콘
│  ├─ styles.css              디자인 토큰 + 모바일 퍼스트/데스크톱 반응형 스타일
│  └─ components/             Header, TickerBar, KpiCards, OpsStatusBar, StoreCards, Timeline,
│                             StoresTab(연동 설정 포함), AttendanceTab, ComplaintsTab
├─ shared/                    프론트·Worker 공용 타입과 KST 시간/라벨 유틸
├─ worker/
│  ├─ index.ts                Worker 진입점 (API → 라우터, 그 외 → Static Assets)
│  ├─ api.ts                  /api/* 라우트 + 요청 검증·에러 응답
│  ├─ service.ts              KPI·타임라인 계산, 자동응답 매칭, 웹훅, 연동 테스트
│  ├─ repository.ts           OpsRepository + D1/인메모리 구현
│  └─ seed.ts                 데모 시드 데이터
├─ migrations/0001_init.sql   D1 스키마
├─ tests/                     Vitest 단위·API 테스트 (+ node:sqlite 기반 D1 shim 테스트)
├─ scripts/visual-check.mjs   로컬 wrangler dev + 헤드리스 브라우저 시각·동작 검증 스크립트
├─ wrangler.jsonc             Worker·Assets·D1 바인딩 설정
├─ vite.config.ts             프론트 빌드(dist/client) + /api 개발 프록시
└─ vitest.config.ts
```

## 3. 로컬 실행

```bash
npm install

# 방법 A) 프론트 개발 서버(Vite, 5173) + 로컬 Worker(wrangler dev, 8787) 동시 실행
npm run dev:worker      # 터미널 1 — Worker + 로컬 D1 (http://127.0.0.1:8787)
npm run dev             # 터미널 2 — Vite 개발 서버 (http://127.0.0.1:5173, /api → 8787 프록시)

# 방법 B) 빌드 산출물을 Worker(Static Assets)로 한 번에 서빙 (가장 간단)
npm run build
npm run db:migrate:local   # 선택: 로컬 D1에 스키마 적용 (안 해도 인메모리 시드로 동작)
npm run preview            # http://127.0.0.1:8787
```

- `npm run typecheck` — 앱/Worker/테스트 3개 tsconfig 타입 검사
- `npm test` — Vitest (인메모리 저장소 + node:sqlite shim 으로 D1 SQL·마이그레이션까지 검증)
- `npm run verify:visual` — 로컬 D1 마이그레이션 → `wrangler dev` → 헤드리스 Chrome 으로
  `downloads/studycafe-dashboard-desktop.png`(1280×800), `downloads/studycafe-dashboard-mobile.png`(390×844, @2x) 캡처 및
  탭·필터·출결·청소·민원·템플릿·연동 테스트·웹훅 호출까지 실제 클릭 검증 후 서버를 정리합니다.
  (Chrome/puppeteer 경로는 환경 변수 `CHROME_PATH`, `PUPPETEER_PKG` 로 바꿀 수 있으며, 기본값은 이 작업 환경 기준입니다.)

## 4. Cloudflare 배포 (Workers + D1)

사전 준비: `npx wrangler login` (또는 `CLOUDFLARE_API_TOKEN` 환경 변수)

```bash
# 1) D1 데이터베이스 생성 → 출력된 database_id 를 wrangler.jsonc 의 REPLACE_WITH_YOUR_D1_UUID 자리에 붙여넣기
npx wrangler d1 create studycafe-ops-dashboard

# 2) 원격 D1 에 스키마 적용
npm run db:migrate:remote

# 3) 빌드 + 배포
npm run deploy            # = vite build && wrangler deploy
```

- 배포 주소는 기본적으로 `https://studycafe-ops-dashboard.<서브도메인>.workers.dev` (예: `kimrlagns3.workers.dev`).
  원하는 이름/도메인은 `wrangler.jsonc` 의 `name`·`routes` 로 조정하세요.
- 첫 API 요청 시 D1 이 비어 있으면 오늘 날짜 데모 시드가 자동으로 들어갑니다.
- 비밀값(API 키·웹훅 토큰)은 대시보드 **연동 설정**에서 저장(D1 `integration_settings`)하거나,
  `wrangler secret put KIOSK_API_KEY` / `KAKAO_WEBHOOK_TOKEN` 으로 주입할 수 있습니다.
  우선순위: 대시보드에서 저장한 값(비어 있지 않으면) > 환경 변수.

## 5. 외부 연동 (밀리언즈·키오스크 / 카카오톡 봇)

> 현재 버전은 **수신 웹훅 엔드포인트와 설정·시뮬레이터**까지 구현된 초안입니다.
> 밀리언즈(또는 매장 키오스크)와 카카오톡 채널/봇의 실제 API 규격에 맞춘 아웃바운드 어댑터는
> 별도 확인 후 `worker/service.ts` 의 `simulateKioskSync` · `replyComplaint` 자리에 붙이면 됩니다.
> 지금의 "카톡 답장 발송"은 실제 발송 대신 `kakao_messages` 발송 로그에 기록하는 시뮬레이션입니다.

### 5-1. 키오스크 웹훅 — `POST /api/webhooks/kiosk`

밀리언즈·키오스크가 좌석/매출 스냅샷을 보내면 매장 좌석·가동률·당일 매출이 갱신됩니다.

```http
POST /api/webhooks/kiosk
Content-Type: application/json
x-api-key: <연동 설정에 저장한 키 — 미설정이면 생략 가능>

{
  "store_code": "mireu-geumho",      // 또는 "store_id": 2
  "occupied_seats": 80,
  "total_seats": 96,                  // 생략 시 매장 기본 좌석수
  "revenue_today": 650000,            // 선택
  "captured_at": "2026-12-21T07:40:00+09:00"  // 선택(기본: 현재 시각)
}
```

- 응답 `201`: `{ "ok": true, "snapshot_id": 9, "store": { "id": 2, "code": "mireu-geumho", ... }, "occupied_seats": 80, "total_seats": 96, "occupancy_rate": 83, "captured_at": "...", "source": "webhook" }`
- `401 UNAUTHORIZED`(키 불일치), `404 STORE_NOT_FOUND`, `400 INVALID_FIELD`(좌석 범위 초과 등)
- 매장 코드: `bihuming-cheomdan`, `mireu-geumho`, `gongbuin-cheomdan`, `myeongjak-imdong`
- 대시보드 **매장별 현황 → 연동 설정**에서 매장별 모드를 `실제 웹훅`으로 바꾸고 웹훅 URL·API 키를 저장한 뒤 **연결 테스트**를 누르면
  같은 서비스 함수로 테스트 핑 1건을 보내 인증·검증·저장까지 확인합니다. `데모 시뮬레이터` 모드는 **데모 동기화** 버튼으로 가상 좌석이 변동합니다.

```bash
curl -X POST https://<배포주소>/api/webhooks/kiosk \
  -H 'content-type: application/json' -H 'x-api-key: <키>' \
  -d '{"store_code":"mireu-geumho","occupied_seats":80,"total_seats":96,"revenue_today":650000}'
```

### 5-2. 카카오 민원 웹훅 — `POST /api/webhooks/kakao`

외부 카톡 봇·채널이 민원을 전달하면 접수 → 키워드 매칭 → 자동 답장(로그 기록)까지 처리합니다.

```http
POST /api/webhooks/kakao
Content-Type: application/json
x-webhook-token: <연동 설정의 카카오 웹훅 토큰 — 미설정이면 생략 가능>

{
  "store_code": "myeongjak-imdong",  // 또는 "store_id": 4
  "nickname": "웹훅테스터",
  "message": "와이파이가 자꾸 끊겨요",
  "category": "wifi",                // 선택 — 생략하면 매칭된 템플릿 카테고리(없으면 other)
  "channel": "kakao"                 // 선택
}
```

- 응답 `201`:
  ```json
  {
    "ok": true,
    "complaint_id": 8,
    "complaint": { "...": "..." },
    "auto_reply": { "sent": true, "text": "와이파이 불편을 드려 죄송합니다…", "template_id": 4, "template_title": "와이파이", "message_id": 8 }
  }
  ```
  매칭되는 활성 템플릿이 없으면 `auto_reply: { "sent": false }` 이고 민원 상태는 `received`(접수)로 남습니다.
- 자동응답은 활성(ON) 템플릿을 id 순서대로 보며, 키워드 중 하나라도 민원 내용에 포함되면(공백·대소문자 무시) 첫 번째로 일치합니다.
  템플릿 문구의 `{name}` 은 민원인 닉네임, `{store}` 은 매장 짧은 이름으로 치환됩니다.

### 5-3. 대시보드 API 목록

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/api/health` | 상태, 저장소 모드(`d1`/`memory`), 오늘 날짜 |
| GET | `/api/overview` | KPI·매장 요약·민원·템플릿·발송 로그·타임라인·설정 (화면 전체 데이터) |
| PATCH | `/api/attendance/:id` | `{ status: "present"\|"late"\|"absent"\|"off" }` 출결 원클릭 변경 (출근 시각 기록) |
| PATCH | `/api/cleaning/:storeId` | `{ status?, areas?: { reading?, lounge?, restroom?, recycling? } }` 청소 상태·구역 체크 |
| POST | `/api/complaints` | `{ store_id, nickname, message, category? }` 테스트 민원 접수(+자동 답장) |
| POST | `/api/complaints/:id/reply` | `{ text? }` 카톡 답장 발송(시뮬레이션) — 생략 시 자동응답 문구/기본 문구 |
| POST | `/api/complaints/:id/resolve` | 처리 완료 |
| PATCH | `/api/templates/:id` | `{ enabled?, template?, keywords?, title?, category? }` 자동응답 템플릿 편집/토글 |
| POST | `/api/kiosk/simulate` | `{ store_id? }` 데모 좌석·매출 동기화 |
| PATCH | `/api/stores/:id` | `{ kiosk_mode?: "demo"\|"webhook", webhook_url?: string\|null }` |
| GET / PATCH | `/api/settings` | 연동 설정 조회 / `{ kiosk_api_key?, kakao_webhook_token? }` 저장(빈 문자열이면 삭제) |
| POST | `/api/integrations/kiosk/test` | `{ store_id }` 연결 테스트(데모 모드 확인 또는 웹훅 경로 테스트 핑) |
| POST | `/api/webhooks/kiosk` | 키오스크 스냅샷 수집 (외부 연동) |
| POST | `/api/webhooks/kakao` | 카카오 민원 수집 + 자동응답 (외부 연동) |

모든 변경 API 는 `{ ok: true, …, overview }` 형태로 최신 오버뷰를 함께 돌려줘 화면이 즉시 갱신됩니다.
오류는 `{ error: "CODE", message: "설명" }` 으로 내려옵니다.

## 6. 시드 데이터 요약 (오늘 기준)

- 매장 4곳: 비허밍 첨단점(84석) · 미르 금호점(96석) · 공부인 첨단점(72석) · 명작 임동점(64석)
- 출결 7명 기준: 출근 6, 결근 1(공부인 첨단점 총무 아주머니), 휴무 1(명작 임동점 총무 아주머니)
- 청소: 3/4 완료(75%), 공부인 첨단점 진행중 → `대체 알림` 배지
- 좌석 194/316석 = 61%, 당일 매출 ₩1,480,000
- 민원 6건(접수 2 · 자동응답 3 · 처리완료 1), 자동 카톡 4건 · 수동 1건
- 자동응답 템플릿 5개(냉난방·소음·결제·와이파이 ON / 청결·분리수거 OFF)

## 7. 보안·운영 메모

- 웹훅 인증은 `x-api-key`(키오스크)·`x-webhook-token`(카카오) 헤더의 단순 문자열 비교입니다. 키를 설정하지 않으면 인증 없이 수신하므로,
  실배포에서는 반드시 키를 설정하고 공개 HTTPS 주소로만 노출하세요. (대시보드·API 자체의 사용자 로그인은 아직 없는 초안입니다.)
- 대시보드에 저장한 키는 `GET /api/overview` 응답에 마지막 4자리 힌트(`••••1234`)만 노출됩니다.
- CORS 는 웹훅 경로에만 허용되어 있고, 대시보드 API 는 같은 출처 요청을 전제로 합니다.
