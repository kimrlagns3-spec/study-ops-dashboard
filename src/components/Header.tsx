import { useMemo, useState } from "react";
import type { Overview } from "../../shared/types";
import { ROLE_LABEL } from "../../shared/types";
import { formatTimeKst } from "../../shared/time";
import { collectAlerts, type TabKey } from "../ui";
import {
  BellIcon,
  CloseIcon,
  LogoMark,
  MenuIcon,
  SearchIcon,
  SettingsIcon,
} from "../icons";

interface HeaderProps {
  overview: Overview;
  onOpenSettings: () => void;
  onNavigate: (tab: TabKey) => void;
  onSelectStore: (storeId: number) => void;
}

type PanelKey = "search" | "alerts" | "menu" | null;

export default function Header({ overview, onOpenSettings, onNavigate, onSelectStore }: HeaderProps) {
  const [panel, setPanel] = useState<PanelKey>(null);
  const [query, setQuery] = useState("");
  const alerts = useMemo(() => collectAlerts(overview), [overview]);

  const toggle = (key: Exclude<PanelKey, null>) => setPanel((cur) => (cur === key ? null : key));

  const q = query.trim().toLowerCase();
  const searchResults = useMemo(() => {
    if (!q) return { stores: [], staff: [], complaints: [] };
    const stores = overview.stores.filter((s) =>
      [s.store.name, s.store.shortName, s.store.address, s.store.code].some((v) => v.toLowerCase().includes(q)),
    );
    const staff: Array<{ storeId: number; storeName: string; label: string; name: string; status: string }> = [];
    for (const s of overview.stores) {
      for (const a of [s.manager, s.cleaner]) {
        if (a && a.name.toLowerCase().includes(q)) {
          staff.push({ storeId: s.store.id, storeName: s.store.shortName, label: ROLE_LABEL[a.role], name: a.name, status: a.status });
        }
      }
    }
    const complaints = overview.complaints.filter((c) =>
      [c.nickname, c.message, c.replyText ?? ""].some((v) => v.toLowerCase().includes(q)),
    );
    return { stores, staff, complaints };
  }, [overview, q]);

  const hasResults = searchResults.stores.length + searchResults.staff.length + searchResults.complaints.length > 0;

  return (
    <header className="site-header" id="top">
      <div className="container header-inner">
        <div className="header-left">
          <button
            type="button"
            className={`icon-btn ${panel === "menu" ? "is-active" : ""}`}
            aria-label="메뉴"
            aria-expanded={panel === "menu"}
            onClick={() => toggle("menu")}
          >
            <MenuIcon size={22} />
          </button>
          <a
            className="brand"
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            <LogoMark size={30} />
            <span className="brand-name">스카이지</span>
            <span className="brand-divider" aria-hidden="true" />
            <span className="brand-sub">StudyEasy Ops</span>
          </a>
        </div>

        <div className="header-right">
          <button
            type="button"
            className={`icon-btn ${panel === "search" ? "is-active" : ""}`}
            aria-label="검색"
            aria-expanded={panel === "search"}
            onClick={() => toggle("search")}
          >
            <SearchIcon size={21} />
          </button>
          <button
            type="button"
            className={`icon-btn has-badge ${panel === "alerts" ? "is-active" : ""}`}
            aria-label={`알림 ${alerts.length}건`}
            aria-expanded={panel === "alerts"}
            onClick={() => toggle("alerts")}
          >
            <BellIcon size={21} />
            {alerts.length > 0 && <span className="icon-badge">{alerts.length}</span>}
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="연동 설정"
            onClick={() => {
              setPanel(null);
              onOpenSettings();
            }}
          >
            <SettingsIcon size={21} />
          </button>
        </div>
      </div>

      {panel === "menu" && (
        <div className="container header-panel">
          <nav className="menu-nav" aria-label="섹션 이동">
            <button type="button" className="menu-link" onClick={() => { setPanel(null); onNavigate("stores"); }}>
              <span className="menu-link-title">매장별 현황</span>
              <span className="menu-link-sub">키오스크 · 밀리언즈 연동, 좌석·매출</span>
            </button>
            <button type="button" className="menu-link" onClick={() => { setPanel(null); onNavigate("attendance"); }}>
              <span className="menu-link-title">출퇴근 · 청소 관리</span>
              <span className="menu-link-sub">총무·총무 아주머니 출결, 구역별 체크리스트</span>
            </button>
            <button type="button" className="menu-link" onClick={() => { setPanel(null); onNavigate("complaints"); }}>
              <span className="menu-link-title">민원 · 카톡 자동화</span>
              <span className="menu-link-sub">카톡 민원 피드, 자동응답 템플릿, 발송 로그</span>
            </button>
            <button type="button" className="menu-link" onClick={() => { setPanel(null); onOpenSettings(); }}>
              <span className="menu-link-title">연동 설정</span>
              <span className="menu-link-sub">웹훅 주소, API 키, 연결 테스트</span>
            </button>
          </nav>
        </div>
      )}

      {panel === "search" && (
        <div className="container header-panel">
          <div className="search-box">
            <SearchIcon size={18} />
            <input
              type="search"
              value={query}
              autoFocus
              placeholder="매장, 직원 이름, 민원 내용 검색"
              aria-label="매장, 직원, 민원 검색"
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="button" className="icon-btn small" aria-label="검색 닫기" onClick={() => { setQuery(""); setPanel(null); }}>
              <CloseIcon size={16} />
            </button>
          </div>
          {q && (
            <div className="search-results">
              {!hasResults && <p className="empty-text">검색 결과가 없어요.</p>}
              {searchResults.stores.length > 0 && (
                <div className="search-group">
                  <div className="search-group-title">매장</div>
                  {searchResults.stores.map((s) => (
                    <button
                      key={s.store.id}
                      type="button"
                      className="search-item"
                      onClick={() => { setPanel(null); setQuery(""); onSelectStore(s.store.id); onNavigate("stores"); }}
                    >
                      <b>{s.store.shortName}</b>
                      <span>{s.store.name} · {s.occupiedSeats}/{s.totalSeats}석</span>
                    </button>
                  ))}
                </div>
              )}
              {searchResults.staff.length > 0 && (
                <div className="search-group">
                  <div className="search-group-title">직원</div>
                  {searchResults.staff.map((p) => (
                    <button
                      key={`${p.storeId}-${p.name}`}
                      type="button"
                      className="search-item"
                      onClick={() => { setPanel(null); setQuery(""); onSelectStore(p.storeId); onNavigate("attendance"); }}
                    >
                      <b>{p.name}</b>
                      <span>{p.storeName} · {p.label}</span>
                    </button>
                  ))}
                </div>
              )}
              {searchResults.complaints.length > 0 && (
                <div className="search-group">
                  <div className="search-group-title">민원</div>
                  {searchResults.complaints.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="search-item"
                      onClick={() => { setPanel(null); setQuery(""); onSelectStore(c.storeId); onNavigate("complaints"); }}
                    >
                      <b>{c.nickname}</b>
                      <span>{c.message}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {panel === "alerts" && (
        <div className="container header-panel">
          <div className="alerts-head">
            <b>확인이 필요한 항목 {alerts.length}건</b>
            <span className="muted">기준 {formatTimeKst(overview.generatedAt)}</span>
          </div>
          {alerts.length === 0 ? (
            <p className="empty-text">지금은 확인이 필요한 항목이 없어요.</p>
          ) : (
            <ul className="alerts-list">
              {alerts.map((a, i) => (
                <li key={`${a.storeId}-${i}`}>
                  <button
                    type="button"
                    className="alert-item"
                    onClick={() => { setPanel(null); onSelectStore(a.storeId); }}
                  >
                    <span className="alert-store">{a.storeName}</span>
                    <span className="alert-reason">{a.reason}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </header>
  );
}
