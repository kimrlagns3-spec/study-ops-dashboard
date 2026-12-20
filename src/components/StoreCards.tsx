import type { Overview, StoreSummary } from "../../shared/types";
import { CLEANING_STATUS_LABEL } from "../../shared/types";
import type { StoreScopeKey } from "../ui";
import { ChevronRight, InfoIcon, StoreIcon } from "../icons";

interface StoreCardsProps {
  overview: Overview;
  scope: StoreScopeKey;
  selectedStoreId: number | null;
  onSelectStore: (storeId: number) => void;
  onOpenStores: () => void;
}

function staffBadge(s: StoreSummary): { cls: string; label: string } {
  if (s.staffAbsent > 0) return { cls: "danger", label: `결근 ${s.staffAbsent}` };
  if (s.staffPresent < s.staffScheduled) return { cls: "warn", label: `출근 ${s.staffPresent}/${s.staffScheduled}` };
  if (s.staffScheduled === 0) return { cls: "neutral", label: "출근 0/0" };
  return { cls: "ok", label: `출근 ${s.staffPresent}/${s.staffScheduled}` };
}

export default function StoreCards({ overview, scope, selectedStoreId, onSelectStore, onOpenStores }: StoreCardsProps) {
  const visible = scope === "alert" ? overview.stores.filter((s) => s.alert) : overview.stores;

  return (
    <section className="store-section" aria-label="매장별 핵심 카드">
      <div className="section-head">
        <h2 className="section-title">
          <StoreIcon size={19} className="section-icon" />
          매장별 핵심 현황
          <InfoIcon size={15} className="info-icon" />
        </h2>
        <button type="button" className="link-more" onClick={onOpenStores}>
          키오스크 현황 <ChevronRight size={15} />
        </button>
      </div>

      {visible.length === 0 ? (
        <div className="empty-card card">주의가 필요한 매장이 없어요.</div>
      ) : (
        <div className="store-cards">
          {visible.map((s, index) => {
            const staff = staffBadge(s);
            const cleanCls = s.cleaning.status === "done" ? "ok" : s.cleaning.status === "in_progress" ? "warn" : "danger";
            return (
              <button
                key={s.store.id}
                type="button"
                className={`store-card ${selectedStoreId === s.store.id ? "selected" : ""}`}
                aria-pressed={selectedStoreId === s.store.id}
                data-store-id={s.store.id}
                onClick={() => onSelectStore(s.store.id)}
              >
                <div className="store-card-row1">
                  <span className="store-rank num">{index + 1}</span>
                  <span className="store-name">{s.store.shortName}</span>
                </div>
                <div className="store-card-row2">
                  <span className="store-seats num">
                    {s.occupiedSeats}
                    <span className="store-cap">/{s.totalSeats}석</span>
                  </span>
                  <span className="store-occ num">{s.occupancyRate}%</span>
                </div>
                <div className="store-card-bar" aria-hidden="true">
                  <span style={{ width: `${s.occupancyRate}%` }} />
                </div>
                <div className="store-card-badges">
                  <span className={`mini-badge ${staff.cls}`}>{staff.label}</span>
                  <span className={`mini-badge ${cleanCls}`}>청소 {CLEANING_STATUS_LABEL[s.cleaning.status]}</span>
                  {s.openComplaints > 0 ? (
                    <span className="mini-badge danger">민원 {s.openComplaints}</span>
                  ) : (
                    <span className="mini-badge neutral">민원 0</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
