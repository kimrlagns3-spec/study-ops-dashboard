import type { Overview } from "../../shared/types";
import { formatWon } from "../../shared/time";

interface KpiCardsProps {
  overview: Overview;
}

export default function KpiCards({ overview }: KpiCardsProps) {
  const { kpi } = overview;
  const offCount = Math.max(0, kpi.staffScheduled - kpi.staffPresent - kpi.staffAbsent - kpi.staffLate);
  const presentStrict = Math.max(0, kpi.staffPresent - kpi.staffLate);

  return (
    <section className="kpi-card card" aria-label="핵심 지표">
      <div className="kpi-half">
        <div className="kpi-head">
          <span className="kpi-title">출퇴근 · 청소</span>
          {kpi.staffAbsent > 0 ? (
            <span className="kpi-chip danger">결근 {kpi.staffAbsent}</span>
          ) : (
            <span className="kpi-chip ok">결근 0</span>
          )}
        </div>
        <div className="kpi-value num">
          {kpi.staffPresent}
          <span className="kpi-unit">/{kpi.staffScheduled}명</span>
        </div>
        <div className="kpi-sub">
          <span>정상 출근 <b>{presentStrict}명</b></span>
          {kpi.staffLate > 0 && <span className="warn-text">지각 {kpi.staffLate}</span>}
          {offCount > 0 && <span>휴무 {offCount}</span>}
        </div>
        <div className="kpi-progress" aria-hidden="true">
          <span style={{ width: `${kpi.cleaningRate}%` }} />
        </div>
        <div className="kpi-foot">
          <span>청소 완료 <b>{kpi.cleaningDone}/{kpi.cleaningTotal} 매장</b></span>
          <span className="kpi-pct num">{kpi.cleaningRate}%</span>
        </div>
      </div>

      <div className="kpi-half">
        <div className="kpi-head">
          <span className="kpi-title">키오스크 · 민원</span>
          <span className="kpi-chip info">가동률</span>
        </div>
        <div className="kpi-value num">
          {kpi.occupancyRate}
          <span className="kpi-unit">%</span>
        </div>
        <div className="kpi-sub">
          <span>좌석 <b className="num">{kpi.occupiedSeats}/{kpi.totalSeats}석</b></span>
          <span>매출 <b className="num">₩{formatWon(kpi.revenueToday)}</b></span>
        </div>
        <div className="kpi-progress blue" aria-hidden="true">
          <span style={{ width: `${kpi.occupancyRate}%` }} />
        </div>
        <div className="kpi-foot">
          <span>미처리 민원 <b className={`num ${kpi.openComplaints > 0 ? "danger-text" : ""}`}>{kpi.openComplaints}건</b></span>
          <span>오늘 자동 카톡 <b className="num">{kpi.autoRepliesToday}건</b></span>
        </div>
      </div>
    </section>
  );
}
