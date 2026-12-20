import type { Overview } from "../../shared/types";
import { formatTimeKst, kstMinutesOfDay } from "../../shared/time";
import { InfoIcon } from "../icons";

interface OpsStatusBarProps {
  overview: Overview;
  now: Date;
}

const DAY_START = 6 * 60; // 06:00
const DAY_END = 24 * 60; // 24:00

export function opsPhaseLabel(minutes: number): string {
  if (minutes < 6 * 60) return "마감 후 점검 시간";
  if (minutes < 10 * 60) return "오전 청소 점검 시간";
  if (minutes < 18 * 60) return "주간 운영 시간";
  if (minutes < 22 * 60) return "저녁 청소·전환 점검 시간";
  return "마감 점검 시간";
}

export function opsAlerts(kpi: Overview["kpi"]): string[] {
  const parts: string[] = [];
  if (kpi.staffAbsent > 0) parts.push(`결근 ${kpi.staffAbsent}건 확인 필요`);
  if (kpi.cleaningDone < kpi.cleaningTotal) parts.push(`청소 미완료 ${kpi.cleaningTotal - kpi.cleaningDone}곳`);
  if (kpi.openComplaints > 0) parts.push(`미처리 민원 ${kpi.openComplaints}건`);
  return parts;
}

export default function OpsStatusBar({ overview, now }: OpsStatusBarProps) {
  const minutes = kstMinutesOfDay(now);
  const phase = opsPhaseLabel(minutes);
  const alerts = opsAlerts(overview.kpi);
  const percent = Math.min(100, Math.max(0, ((minutes - DAY_START) / (DAY_END - DAY_START)) * 100));

  return (
    <section className="status-card card" aria-label="오늘의 운영 상태">
      <div className="status-row">
        <div className="status-head">
          <span className="status-dot" aria-hidden="true" />
          <span className="status-title">오늘의 운영 상태</span>
          <InfoIcon size={15} />
          <span className="status-time num">{formatTimeKst(now)} 기준</span>
        </div>
        <div
          className="status-track-wrap"
          role="img"
          aria-label={`운영 시간 06시~24시 중 현재 ${formatTimeKst(now)}`}
        >
          <div className="status-track" aria-hidden="true" />
          <div className="status-knob" style={{ left: `${percent}%` }} aria-hidden="true" />
        </div>
      </div>
      <div className="status-summary">
        <b>{phase}</b>
        {alerts.length > 0 ? (
          alerts.map((a) => (
            <span key={a} className="status-alert">
              <span className="sep" aria-hidden="true">·</span>
              {a}
            </span>
          ))
        ) : (
          <span className="status-ok">
            <span className="sep" aria-hidden="true">·</span>
            모든 매장 정상 운영 중
          </span>
        )}
      </div>
    </section>
  );
}
