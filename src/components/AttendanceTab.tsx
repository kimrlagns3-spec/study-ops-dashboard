import type {
  Attendance,
  AttendanceStatus,
  CleaningAreas,
  CleaningStatus,
  Overview,
} from "../../shared/types";
import {
  ATTENDANCE_STATUS_LABEL,
  CLEANING_AREA_LABEL,
  CLEANING_STATUS_LABEL,
  ROLE_LABEL,
} from "../../shared/types";
import { formatTimeKst } from "../../shared/time";
import { CheckIcon, UsersIcon } from "../icons";

interface AttendanceTabProps {
  overview: Overview;
  selectedStoreId: number | null;
  onClearStore: () => void;
  busy: boolean;
  onSetAttendance: (id: number, status: AttendanceStatus) => void;
  onSetCleaning: (storeId: number, patch: { status?: CleaningStatus; areas?: Partial<CleaningAreas> }) => void;
}

const STATUS_ORDER: AttendanceStatus[] = ["present", "late", "absent", "off"];
const CLEAN_STATUS_ORDER: CleaningStatus[] = ["pending", "in_progress", "done"];
const AREA_KEYS: Array<keyof CleaningAreas> = ["reading", "lounge", "restroom", "recycling"];

function statusBadgeClass(status: AttendanceStatus): string {
  if (status === "present") return "ok";
  if (status === "late") return "warn";
  if (status === "absent") return "danger";
  return "neutral";
}

function StaffCard({
  row,
  busy,
  onSetAttendance,
}: {
  row: Attendance;
  busy: boolean;
  onSetAttendance: AttendanceTabProps["onSetAttendance"];
}) {
  return (
    <div className={`staff-card status-${row.status}`} data-attendance-id={row.id}>
      <div className="staff-top">
        <span className={`role-pill ${row.role}`}>{ROLE_LABEL[row.role]}</span>
        <span className="staff-name">{row.name}</span>
        <span className={`status-badge ${statusBadgeClass(row.status)}`}>{ATTENDANCE_STATUS_LABEL[row.status]}</span>
      </div>
      <div className="staff-meta num">
        {row.checkInAt
          ? `출근 시각 ${formatTimeKst(row.checkInAt)}`
          : row.note ?? "출근 기록 없음"}
      </div>
      <div className="status-buttons" role="group" aria-label={`${row.name} 출결 변경`}>
        {STATUS_ORDER.map((st) => (
          <button
            key={st}
            type="button"
            className={`status-btn ${st} ${row.status === st ? "active" : ""}`}
            aria-pressed={row.status === st}
            disabled={busy}
            onClick={() => onSetAttendance(row.id, st)}
          >
            {ATTENDANCE_STATUS_LABEL[st]}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function AttendanceTab({
  overview,
  selectedStoreId,
  onClearStore,
  busy,
  onSetAttendance,
  onSetCleaning,
}: AttendanceTabProps) {
  const visible = selectedStoreId !== null
    ? overview.stores.filter((s) => s.store.id === selectedStoreId)
    : overview.stores;

  return (
    <div className="tab-panel">
      <div className="tab-toolbar">
        <div>
          <h3 className="tab-title">출퇴근 · 청소 관리 <span className="tab-title-sub">총무 · 총무 아주머니</span></h3>
          <p className="tab-desc">출결을 원클릭으로 바꾸면 출근 시각이 기록되고, 청소 구역 체크리스트와 대체 알림 배지가 바로 반영됩니다.</p>
        </div>
        <div className="tab-summary-chips">
          <span className="summary-chip"><UsersIcon size={14} /> 출근 <b className="num">{overview.kpi.staffPresent}/{overview.kpi.staffScheduled}</b></span>
          <span className={`summary-chip ${overview.kpi.staffAbsent > 0 ? "danger" : ""}`}>결근 <b className="num">{overview.kpi.staffAbsent}</b></span>
          <span className={`summary-chip ${overview.kpi.cleaningDone < overview.kpi.cleaningTotal ? "warn" : "ok"}`}>청소 완료 <b className="num">{overview.kpi.cleaningDone}/{overview.kpi.cleaningTotal}</b></span>
        </div>
      </div>

      {selectedStoreId !== null && (
        <div className="scope-note">
          선택한 매장만 표시 중
          <button type="button" className="link-more" onClick={onClearStore}>전체 매장 보기</button>
        </div>
      )}

      <div className="att-list">
        {visible.map((summary) => {
          const { store, manager, cleaner, cleaning } = summary;
          const staff = [manager, cleaner].filter((a): a is Attendance => a !== null);
          const cleanCls = cleaning.status === "done" ? "ok" : cleaning.status === "in_progress" ? "warn" : "danger";
          const substitute =
            summary.staffAbsent > 0
              ? { cls: "danger", text: `대체 알림 · 결근 ${summary.staffAbsent}명` }
              : cleaning.status !== "done"
                ? { cls: "warn", text: "대체 알림 · 청소 미완료" }
                : null;

          return (
            <section className="att-store" key={store.id} data-store-id={store.id}>
              <div className="att-store-head">
                <div className="att-store-title">
                  <b>{store.shortName}</b>
                  <span className="muted">{store.name}</span>
                </div>
                <div className="att-store-badges">
                  <span className={`pill ${cleanCls}`}>청소 {CLEANING_STATUS_LABEL[cleaning.status]}</span>
                  {substitute && <span className={`pill ${substitute.cls}`}>{substitute.text}</span>}
                </div>
              </div>

              <div className="staff-grid">
                {staff.map((row) => (
                  <StaffCard key={row.id} row={row} busy={busy} onSetAttendance={onSetAttendance} />
                ))}
                {staff.length === 0 && <p className="empty-text">오늘 배정된 인력이 없어요.</p>}
              </div>

              <div className="clean-block">
                <div className="clean-head">
                  <span className="clean-title">청소 체크리스트</span>
                  <div className="clean-status-btns" role="group" aria-label={`${store.shortName} 청소 상태`}>
                    {CLEAN_STATUS_ORDER.map((st) => (
                      <button
                        key={st}
                        type="button"
                        className={`status-btn ${st} ${cleaning.status === st ? "active" : ""}`}
                        aria-pressed={cleaning.status === st}
                        disabled={busy}
                        onClick={() => onSetCleaning(store.id, { status: st })}
                      >
                        {CLEANING_STATUS_LABEL[st]}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="clean-areas">
                  {AREA_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={`area-check ${cleaning.areas[key] ? "checked" : ""}`}
                      aria-pressed={cleaning.areas[key]}
                      disabled={busy}
                      onClick={() => onSetCleaning(store.id, { areas: { [key]: !cleaning.areas[key] } })}
                    >
                      <span className="checkbox" aria-hidden="true">{cleaning.areas[key] && <CheckIcon size={13} />}</span>
                      {CLEANING_AREA_LABEL[key]}
                    </button>
                  ))}
                </div>
                <div className="clean-foot num">
                  {cleaning.completedAt
                    ? `완료 ${formatTimeKst(cleaning.completedAt)}`
                    : cleaning.startedAt
                      ? `시작 ${formatTimeKst(cleaning.startedAt)} · 진행중`
                      : "아직 시작 전"}
                  {cleaning.assignee ? <span className="muted"> · 담당 {cleaning.assignee}</span> : null}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
