import type { Overview } from "../../shared/types";
import type { StoreScopeKey } from "../ui";
import { CloseIcon } from "../icons";

interface TickerBarProps {
  overview: Overview;
  scope: StoreScopeKey;
  onScopeChange: (scope: StoreScopeKey) => void;
  selectedStoreName: string | null;
  onClearStore: () => void;
}

export default function TickerBar({ overview, scope, onScopeChange, selectedStoreName, onClearStore }: TickerBarProps) {
  const { kpi } = overview;
  return (
    <div className="ticker-wrap">
      <div className="container ticker-inner">
        <div className="seg-toggle" role="tablist" aria-label="매장 범위">
          <button
            type="button"
            role="tab"
            aria-selected={scope === "all"}
            className={scope === "all" ? "active" : ""}
            onClick={() => onScopeChange("all")}
          >
            전체
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scope === "alert"}
            className={scope === "alert" ? "active" : ""}
            onClick={() => onScopeChange("alert")}
          >
            주의매장
            {kpi.alertStoreCount > 0 && <span className="seg-count">{kpi.alertStoreCount}</span>}
          </button>
        </div>

        <div className="ticker-stats" aria-label="실시간 운영 요약">
          <span className="ticker-stat">
            운영 매장 <b className="num">{kpi.storeCount}개</b>
          </span>
          <span className="ticker-sep" aria-hidden="true">·</span>
          <span className="ticker-stat">
            출근 <b className="num">{kpi.staffPresent}/{kpi.staffScheduled}</b>
          </span>
          <span className="ticker-sep" aria-hidden="true">·</span>
          <span className="ticker-stat">
            청소 <b className="num">{kpi.cleaningDone}/{kpi.cleaningTotal}</b>
          </span>
          <span className="ticker-sep" aria-hidden="true">·</span>
          <span className="ticker-stat">
            미처리 민원 <b className={`num ${kpi.openComplaints > 0 ? "warn-text" : ""}`}>{kpi.openComplaints}건</b>
          </span>
        </div>

        {selectedStoreName ? (
          <button type="button" className="filter-chip" onClick={onClearStore} aria-label={`${selectedStoreName} 필터 해제`}>
            <span>선택 매장: <b>{selectedStoreName}</b></span>
            <CloseIcon size={14} />
          </button>
        ) : (
          <span className="demo-pill" title="예시 매장과 가상 수치로 동작하는 데모 데이터입니다">데모 데이터</span>
        )}
      </div>
    </div>
  );
}
