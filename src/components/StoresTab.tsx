import { useState } from "react";
import type { Overview, StoreSummary, KioskTestResult } from "../../shared/types";
import { ATTENDANCE_STATUS_LABEL, KIOSK_MODE_LABEL } from "../../shared/types";
import { formatTimeKst, formatWon } from "../../shared/time";
import { CheckIcon, CloseIcon, PlugIcon, RefreshIcon } from "../icons";

interface StoresTabProps {
  overview: Overview;
  selectedStoreId: number | null;
  onClearStore: () => void;
  busy: boolean;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  onSimulate: (storeId?: number) => void;
  onSaveSettings: (patch: { kiosk_api_key?: string; kakao_webhook_token?: string }) => Promise<boolean>;
  onPatchStore: (id: number, patch: { kiosk_mode?: "demo" | "webhook"; webhook_url?: string | null }) => Promise<boolean>;
  onTestStore: (id: number) => Promise<KioskTestResult | null>;
}

function attendanceClass(status: string): string {
  if (status === "present") return "ok";
  if (status === "late") return "warn";
  if (status === "absent") return "danger";
  return "neutral";
}

function StoreDetail({ summary }: { summary: StoreSummary }) {
  const { store, manager, cleaner, cleaning } = summary;
  return (
    <article className={`store-detail ${summary.alert ? "is-alert" : ""}`} data-store-id={store.id}>
      <div className="store-detail-head">
        <div>
          <h4 className="store-detail-name">{store.name}</h4>
          <div className="store-detail-addr">{store.address} · {store.openHours} · {store.totalSeats}석</div>
        </div>
        <span className={`mode-badge ${store.kioskMode}`}>{KIOSK_MODE_LABEL[store.kioskMode]}</span>
      </div>

      <div className="seat-row">
        <div className="seat-num num">
          <b>{summary.occupiedSeats}</b>
          <span>/{summary.totalSeats}석</span>
        </div>
        <div className="seat-bar" aria-hidden="true">
          <span style={{ width: `${summary.occupancyRate}%` }} />
        </div>
        <div className="seat-pct num">{summary.occupancyRate}%</div>
      </div>

      <dl className="detail-grid">
        <div>
          <dt>당일 매출</dt>
          <dd className="num">₩{formatWon(summary.revenueToday)}</dd>
        </div>
        <div>
          <dt>총무</dt>
          <dd>
            {manager ? (
              <>
                {manager.name}
                <span className={`mini-badge ${attendanceClass(manager.status)}`}>{ATTENDANCE_STATUS_LABEL[manager.status]}</span>
              </>
            ) : (
              <span className="muted">미배정</span>
            )}
          </dd>
        </div>
        <div>
          <dt>총무 아주머니</dt>
          <dd>
            {cleaner ? (
              <>
                {cleaner.name}
                <span className={`mini-badge ${attendanceClass(cleaner.status)}`}>{ATTENDANCE_STATUS_LABEL[cleaner.status]}</span>
              </>
            ) : (
              <span className="muted">미배정</span>
            )}
          </dd>
        </div>
        <div>
          <dt>최근 동기화</dt>
          <dd className="num">
            {summary.lastSyncAt ? `${formatTimeKst(summary.lastSyncAt)} · ${summary.lastSyncSource === "webhook" ? "웹훅" : "데모"}` : "동기화 전"}
          </dd>
        </div>
        <div>
          <dt>청소 상태</dt>
          <dd>
            {cleaning.status === "done" ? "완료" : cleaning.status === "in_progress" ? "진행중" : "미시작"}
            {cleaning.assignee ? <span className="muted"> · {cleaning.assignee}</span> : null}
          </dd>
        </div>
        <div>
          <dt>민원</dt>
          <dd>
            미처리 <b className={summary.openComplaints > 0 ? "danger-text" : ""}>{summary.openComplaints}건</b>
            <span className="muted"> / 오늘 {summary.totalComplaints}건</span>
          </dd>
        </div>
      </dl>

      {summary.alertReasons.length > 0 && (
        <div className="alert-line">
          {summary.alertReasons.map((r) => (
            <span key={r} className="mini-badge danger">{r}</span>
          ))}
        </div>
      )}
    </article>
  );
}

function IntegrationPanel({
  overview,
  onClearStore,
  onSaveSettings,
  onPatchStore,
  onTestStore,
  onClose,
}: {
  overview: Overview;
  onClearStore: () => void;
  onSaveSettings: StoresTabProps["onSaveSettings"];
  onPatchStore: StoresTabProps["onPatchStore"];
  onTestStore: StoresTabProps["onTestStore"];
  onClose: () => void;
}) {
  const { settings } = overview;
  const [kioskKey, setKioskKey] = useState("");
  const [kakaoToken, setKakaoToken] = useState("");
  const [webhookDrafts, setWebhookDrafts] = useState<Record<number, string>>({});
  const [testResults, setTestResults] = useState<Record<number, KioskTestResult>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const kioskUrl = `${origin}${settings.kioskWebhookPath}`;
  const kakaoUrl = `${origin}${settings.kakaoWebhookPath}`;

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      setCopied(null);
    }
  };

  const saveKioskKey = async () => {
    setWorking("kiosk-key");
    const ok = await onSaveSettings({ kiosk_api_key: kioskKey.trim() });
    if (ok) setKioskKey("");
    setWorking(null);
  };

  const saveKakaoToken = async () => {
    setWorking("kakao-token");
    const ok = await onSaveSettings({ kakao_webhook_token: kakaoToken.trim() });
    if (ok) setKakaoToken("");
    setWorking(null);
  };

  const saveStore = async (id: number, patch: { kiosk_mode?: "demo" | "webhook"; webhook_url?: string | null }) => {
    setWorking(`store-${id}`);
    await onPatchStore(id, patch);
    setWorking(null);
  };

  const runTest = async (id: number) => {
    setWorking(`test-${id}`);
    const result = await onTestStore(id);
    setWorking(null);
    if (result) setTestResults((cur) => ({ ...cur, [id]: result }));
  };

  return (
    <div className="integration-panel">
      <div className="int-head">
        <h4><PlugIcon size={17} /> 밀리언즈 · 키오스크 · 카카오톡 연동 설정</h4>
        <button type="button" className="icon-btn small" aria-label="연동 설정 닫기" onClick={onClose}>
          <CloseIcon size={16} />
        </button>
      </div>

      <div className="int-endpoints">
        <div className="endpoint">
          <span className="endpoint-label">키오스크 웹훅 (POST)</span>
          <code>{kioskUrl}</code>
          <button type="button" className="btn-ghost" onClick={() => copy(kioskUrl, "kiosk")}>
            {copied === "kiosk" ? "복사됨" : "복사"}
          </button>
        </div>
        <div className="endpoint">
          <span className="endpoint-label">카카오 민원 웹훅 (POST)</span>
          <code>{kakaoUrl}</code>
          <button type="button" className="btn-ghost" onClick={() => copy(kakaoUrl, "kakao")}>
            {copied === "kakao" ? "복사됨" : "복사"}
          </button>
        </div>
      </div>

      <div className="int-security">
        <label className="field">
          <span className="field-label">
            키오스크 API 키
            <em>{settings.hasKioskApiKey ? `설정됨 (${settings.kioskApiKeyHint})` : "미설정 · 비워두면 인증 없이 수신"}</em>
          </span>
          <div className="field-row">
            <input
              type="password"
              autoComplete="off"
              placeholder={settings.hasKioskApiKey ? "새 키로 변경하려면 입력" : "밀리언즈·키오스크와 공유할 키"}
              value={kioskKey}
              onChange={(e) => setKioskKey(e.target.value)}
            />
            <button type="button" className="btn-outline" disabled={working === "kiosk-key"} onClick={saveKioskKey}>
              {kioskKey.trim() === "" && settings.hasKioskApiKey ? "키 삭제" : "저장"}
            </button>
          </div>
        </label>
        <label className="field">
          <span className="field-label">
            카카오 웹훅 토큰
            <em>{settings.hasKakaoToken ? `설정됨 (${settings.kakaoTokenHint})` : "미설정 · 비워두면 인증 없이 수신"}</em>
          </span>
          <div className="field-row">
            <input
              type="password"
              autoComplete="off"
              placeholder={settings.hasKakaoToken ? "새 토큰으로 변경하려면 입력" : "x-webhook-token 헤더로 검증할 토큰"}
              value={kakaoToken}
              onChange={(e) => setKakaoToken(e.target.value)}
            />
            <button type="button" className="btn-outline" disabled={working === "kakao-token"} onClick={saveKakaoToken}>
              {kakaoToken.trim() === "" && settings.hasKakaoToken ? "토큰 삭제" : "저장"}
            </button>
          </div>
        </label>
      </div>

      <div className="int-stores">
        <div className="int-stores-title">매장별 연동 모드 · 웹훅 URL</div>
        {overview.stores.map(({ store }) => {
          const draft = webhookDrafts[store.id] ?? store.webhookUrl ?? "";
          const result = testResults[store.id];
          return (
            <div className="int-store" key={store.id}>
              <div className="int-store-row">
                <span className="int-store-name">{store.shortName}</span>
                <select
                  aria-label={`${store.shortName} 연동 모드`}
                  value={store.kioskMode}
                  onChange={(e) => saveStore(store.id, { kiosk_mode: e.target.value as "demo" | "webhook" })}
                >
                  <option value="demo">데모 시뮬레이터</option>
                  <option value="webhook">실제 웹훅</option>
                </select>
                <input
                  type="url"
                  aria-label={`${store.shortName} 웹훅 URL`}
                  placeholder="https://... (수신 웹훅 URL)"
                  value={draft}
                  onChange={(e) => setWebhookDrafts((cur) => ({ ...cur, [store.id]: e.target.value }))}
                />
                <button
                  type="button"
                  className="btn-outline"
                  disabled={working === `store-${store.id}`}
                  onClick={() => saveStore(store.id, { webhook_url: draft.trim() === "" ? null : draft.trim() })}
                >
                  URL 저장
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={working === `test-${store.id}`}
                  onClick={() => runTest(store.id)}
                >
                  연결 테스트
                </button>
              </div>
              {result && (
                <div className={`test-result ${result.ok ? "ok" : "fail"}`} role="status">
                  {result.ok ? <CheckIcon size={15} /> : <CloseIcon size={15} />}
                  <span>{result.message}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="int-note">
        실제 배포 시 밀리언즈·키오스크가 <code>POST /api/webhooks/kiosk</code> 로 <code>store_code, occupied_seats, total_seats, revenue_today</code> 를 보내면 좌석·매출이 갱신됩니다. 카카오 봇은 <code>POST /api/webhooks/kakao</code> 로 민원을 전달할 수 있습니다.
      </p>
    </div>
  );
}

export default function StoresTab({
  overview,
  selectedStoreId,
  onClearStore,
  busy,
  settingsOpen,
  onToggleSettings,
  onSimulate,
  onSaveSettings,
  onPatchStore,
  onTestStore,
}: StoresTabProps) {
  const visible = selectedStoreId !== null
    ? overview.stores.filter((s) => s.store.id === selectedStoreId)
    : overview.stores;

  return (
    <div className="tab-panel">
      <div className="tab-toolbar">
        <div>
          <h3 className="tab-title">매장별 현황 <span className="tab-title-sub">키오스크 · 밀리언즈 연동</span></h3>
          <p className="tab-desc">실시간 좌석 가동률, 당일 매출, 담당 인력, 연동 모드를 매장별로 확인합니다.</p>
        </div>
        <div className="tab-actions">
          <button type="button" className={`btn-outline ${settingsOpen ? "is-active" : ""}`} onClick={onToggleSettings}>
            <PlugIcon size={16} /> 연동 설정
          </button>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => onSimulate()}>
            <RefreshIcon size={16} /> 데모 동기화
          </button>
        </div>
      </div>

      {selectedStoreId !== null && (
        <div className="scope-note">
          선택한 매장만 표시 중
          <button type="button" className="link-more" onClick={onClearStore}>전체 매장 보기</button>
        </div>
      )}

      {settingsOpen && (
        <IntegrationPanel
          overview={overview}
          onClearStore={onClearStore}
          onSaveSettings={onSaveSettings}
          onPatchStore={onPatchStore}
          onTestStore={onTestStore}
          onClose={onToggleSettings}
        />
      )}

      <div className="store-detail-grid">
        {visible.map((summary) => (
          <StoreDetail key={summary.store.id} summary={summary} />
        ))}
      </div>
    </div>
  );
}
