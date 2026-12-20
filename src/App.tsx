import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AttendanceStatus,
  AutoReplyResult,
  CleaningAreas,
  CleaningStatus,
  ComplaintCategory,
  KakaoTemplate,
  KioskTestResult,
  Overview,
} from "../shared/types";
import { ATTENDANCE_STATUS_LABEL } from "../shared/types";
import { formatTimeKst } from "../shared/time";
import { api } from "./api";
import Header from "./components/Header";
import TickerBar from "./components/TickerBar";
import KpiCards from "./components/KpiCards";
import OpsStatusBar from "./components/OpsStatusBar";
import StoreCards from "./components/StoreCards";
import Timeline from "./components/Timeline";
import StoresTab from "./components/StoresTab";
import AttendanceTab from "./components/AttendanceTab";
import ComplaintsTab from "./components/ComplaintsTab";
import type { StoreScopeKey, TabKey, TimelineFilterKey } from "./ui";
import { LogoMark } from "./icons";

export default function App() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("stores");
  const [scope, setScope] = useState<StoreScopeKey>("all");
  const [selectedStoreId, setSelectedStoreId] = useState<number | null>(null);
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilterKey>("all");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const toastTimer = useRef<number | undefined>(undefined);
  const tabsRef = useRef<HTMLElement>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const load = useCallback(async (silent = false) => {
    try {
      const data = await api.overview();
      setOverview(data);
      setLoadError(null);
    } catch (err) {
      if (!silent) {
        setLoadError(err instanceof Error ? err.message : "운영 현황을 불러오지 못했습니다.");
      }
    }
  }, []);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => void load(true), 60_000);
    const clock = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
      window.clearTimeout(toastTimer.current);
    };
  }, [load]);

  const scrollToTabs = useCallback(() => {
    window.requestAnimationFrame(() => {
      const el = tabsRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY - 64;
      window.scrollTo({ top, behavior: "smooth" });
    });
  }, []);

  const selectedStoreName = useMemo(() => {
    if (!overview || selectedStoreId === null) return null;
    return overview.stores.find((s) => s.store.id === selectedStoreId)?.store.shortName ?? null;
  }, [overview, selectedStoreId]);

  const handleNavigate = (next: TabKey) => {
    setTab(next);
    scrollToTabs();
  };

  const handleSelectStore = (storeId: number) => {
    setSelectedStoreId((cur) => {
      const next = cur === storeId ? null : storeId;
      if (next !== null) scrollToTabs();
      return next;
    });
  };

  const handleOpenSettings = () => {
    setTab("stores");
    setSettingsOpen(true);
    scrollToTabs();
  };

  // ── 공통 변이 처리 ────────────────────────────────────────────────
  const applyOverview = (next: Overview) => setOverview(next);

  const handleSetAttendance = async (id: number, status: AttendanceStatus) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.setAttendanceStatus(id, status);
      applyOverview(res.overview);
      showToast(`${res.attendance.name} · ${ATTENDANCE_STATUS_LABEL[status]} 처리됨`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "출퇴근 상태를 바꾸지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleSetCleaning = async (storeId: number, patch: { status?: CleaningStatus; areas?: Partial<CleaningAreas> }) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.updateCleaning(storeId, patch);
      applyOverview(res.overview);
      showToast(
        res.cleaning.status === "done"
          ? "청소 완료로 변경했습니다."
          : res.cleaning.status === "in_progress"
            ? "청소 진행중으로 변경했습니다."
            : "청소 상태를 업데이트했습니다.",
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "청소 상태를 바꾸지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleSimulate = async (storeId?: number) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.simulateKiosk(storeId);
      applyOverview(res.overview);
      showToast(`데모 좌석 동기화 완료 · ${res.snapshots.length}개 매장`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "데모 동기화에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (patch: { kiosk_api_key?: string; kakao_webhook_token?: string }): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const res = await api.updateSettings(patch);
      applyOverview(res.overview);
      showToast("연동 설정이 저장되었습니다.");
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : "연동 설정을 저장하지 못했습니다.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handlePatchStore = async (
    id: number,
    patch: { kiosk_mode?: "demo" | "webhook"; webhook_url?: string | null },
  ): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const res = await api.updateStore(id, patch);
      applyOverview(res.overview);
      showToast(`${res.store.shortName} 연동 설정이 저장되었습니다.`);
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : "매장 연동 설정을 저장하지 못했습니다.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleTestStore = async (id: number): Promise<KioskTestResult | null> => {
    try {
      const res = await api.testKiosk(id);
      applyOverview(res.overview);
      return res.result;
    } catch (err) {
      showToast(err instanceof Error ? err.message : "연결 테스트에 실패했습니다.");
      return null;
    }
  };

  const handleCreateComplaint = async (input: {
    store_id: number;
    nickname: string;
    message: string;
    category?: ComplaintCategory;
  }): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const res = await api.createComplaint(input);
      applyOverview(res.overview);
      const reply: AutoReplyResult = res.auto_reply;
      showToast(
        reply.sent
          ? `민원 접수 · 자동 답장 발송됨 (${reply.templateTitle ?? "템플릿"})`
          : "민원이 접수되었습니다. (일치하는 자동응답 템플릿 없음)",
      );
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : "민원을 접수하지 못했습니다.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleReplyComplaint = async (id: number) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.replyComplaint(id);
      applyOverview(res.overview);
      showToast(`카톡 답장 발송 완료 · ${res.message.nickname}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "답장을 보내지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleResolveComplaint = async (id: number) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.resolveComplaint(id);
      applyOverview(res.overview);
      showToast("민원을 처리 완료로 표시했습니다.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "처리 상태를 바꾸지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleTemplate = async (tpl: KakaoTemplate) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.updateTemplate(tpl.id, { enabled: !tpl.enabled });
      applyOverview(res.overview);
      showToast(`${tpl.title} 자동응답 ${res.template.enabled ? "ON" : "OFF"}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "템플릿을 변경하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTemplate = async (id: number, patch: { template?: string; keywords?: string[] }): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const res = await api.updateTemplate(id, patch);
      applyOverview(res.overview);
      showToast(`템플릿이 저장되었습니다.`);
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : "템플릿을 저장하지 못했습니다.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!overview) {
    return (
      <div className="app loading-screen">
        <div className="loading-box">
          <LogoMark size={40} />
          <b>스카이지 운영 대시보드</b>
          {loadError ? (
            <>
              <p className="loading-error">{loadError}</p>
              <button type="button" className="btn-primary" onClick={() => void load()}>다시 불러오기</button>
            </>
          ) : (
            <p>운영 현황을 불러오는 중…</p>
          )}
        </div>
      </div>
    );
  }

  const { kpi } = overview;

  return (
    <div className="app">
      <Header
        overview={overview}
        onOpenSettings={handleOpenSettings}
        onNavigate={handleNavigate}
        onSelectStore={handleSelectStore}
      />

      <TickerBar
        overview={overview}
        scope={scope}
        onScopeChange={setScope}
        selectedStoreName={selectedStoreName}
        onClearStore={() => setSelectedStoreId(null)}
      />

      <main className="container page">
        <div className="hero-grid">
          <div className="hero-left">
            <KpiCards overview={overview} />
            <OpsStatusBar overview={overview} now={now} />
            <StoreCards
              overview={overview}
              scope={scope}
              selectedStoreId={selectedStoreId}
              onSelectStore={handleSelectStore}
              onOpenStores={() => handleNavigate("stores")}
            />
          </div>
          <aside className="hero-right">
            <Timeline
              overview={overview}
              filter={timelineFilter}
              onFilterChange={setTimelineFilter}
              selectedStoreId={selectedStoreId}
            />
          </aside>
        </div>

        <section className="tabs-card card" ref={tabsRef} id="tabs">
          <div className="tab-nav" role="tablist" aria-label="운영 메뉴">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "stores"}
              className={`tab-btn ${tab === "stores" ? "active" : ""}`}
              onClick={() => setTab("stores")}
            >
              <span className="tab-full">매장별 현황</span><span className="tab-short">매장</span>
            </button>
            <span className="tab-sep" aria-hidden="true" />
            <button
              type="button"
              role="tab"
              aria-selected={tab === "attendance"}
              className={`tab-btn ${tab === "attendance" ? "active" : ""}`}
              onClick={() => setTab("attendance")}
            >
              <span className="tab-full">출퇴근·청소 관리</span><span className="tab-short">출퇴근·청소</span>
              {(kpi.staffAbsent > 0 || kpi.cleaningDone < kpi.cleaningTotal) && <span className="tab-dot" aria-hidden="true" />}
            </button>
            <span className="tab-sep" aria-hidden="true" />
            <button
              type="button"
              role="tab"
              aria-selected={tab === "complaints"}
              className={`tab-btn ${tab === "complaints" ? "active" : ""}`}
              onClick={() => setTab("complaints")}
            >
              <span className="tab-full">민원·카톡 자동화</span><span className="tab-short">민원·카톡</span>
              {kpi.openComplaints > 0 && <span className="tab-count">{kpi.openComplaints}</span>}
            </button>
          </div>

          {tab === "stores" && (
            <StoresTab
              overview={overview}
              selectedStoreId={selectedStoreId}
              onClearStore={() => setSelectedStoreId(null)}
              busy={busy}
              settingsOpen={settingsOpen}
              onToggleSettings={() => setSettingsOpen((v) => !v)}
              onSimulate={handleSimulate}
              onSaveSettings={handleSaveSettings}
              onPatchStore={handlePatchStore}
              onTestStore={handleTestStore}
            />
          )}
          {tab === "attendance" && (
            <AttendanceTab
              overview={overview}
              selectedStoreId={selectedStoreId}
              onClearStore={() => setSelectedStoreId(null)}
              busy={busy}
              onSetAttendance={handleSetAttendance}
              onSetCleaning={handleSetCleaning}
            />
          )}
          {tab === "complaints" && (
            <ComplaintsTab
              overview={overview}
              selectedStoreId={selectedStoreId}
              onClearStore={() => setSelectedStoreId(null)}
              busy={busy}
              onCreateComplaint={handleCreateComplaint}
              onReplyComplaint={handleReplyComplaint}
              onResolveComplaint={handleResolveComplaint}
              onToggleTemplate={handleToggleTemplate}
              onSaveTemplate={handleSaveTemplate}
            />
          )}
        </section>

        <footer className="page-foot">
          <span>스카이지 · StudyEasy Ops — 스터디카페 다점포 운영 대시보드 (초안)</span>
          <span>
            저장소: {overview.storage === "d1" ? "Cloudflare D1" : "인메모리 시드(폴백)"} · {formatTimeKst(overview.generatedAt)} 갱신 ·
            예시 매장과 가상 수치를 사용한 데모 데이터입니다.
          </span>
        </footer>
      </main>

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
