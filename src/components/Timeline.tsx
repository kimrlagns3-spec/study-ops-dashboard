import { useMemo, useState } from "react";
import type { Overview, TimelineEvent } from "../../shared/types";
import { formatRelativeKst, formatTimeKst } from "../../shared/time";
import type { TimelineFilterKey } from "../ui";
import { ChevronDown, TimelineIcon } from "../icons";

interface TimelineProps {
  overview: Overview;
  filter: TimelineFilterKey;
  onFilterChange: (filter: TimelineFilterKey) => void;
  selectedStoreId: number | null;
}

const FILTERS: Array<{ key: TimelineFilterKey; label: string }> = [
  { key: "all", label: "전체" },
  { key: "attendance", label: "출퇴근·청소" },
  { key: "complaint", label: "민원·카톡" },
  { key: "kiosk", label: "키오스크" },
];

const COLLAPSED_COUNT = 6;

export default function Timeline({ overview, filter, onFilterChange, selectedStoreId }: TimelineProps) {
  const [expanded, setExpanded] = useState(false);

  const filtered = useMemo(() => {
    return overview.timeline.filter((ev) => {
      if (filter !== "all" && ev.filter !== filter) return false;
      if (selectedStoreId !== null && ev.storeId !== selectedStoreId) return false;
      return true;
    });
  }, [overview.timeline, filter, selectedStoreId]);

  const visible: TimelineEvent[] = expanded ? filtered : filtered.slice(0, COLLAPSED_COUNT);

  return (
    <section className="timeline-card card" aria-label="오늘의 타임라인">
      <div className="timeline-head">
        <h2 className="section-title">
          <TimelineIcon size={19} className="section-icon" />
          오늘의 타임라인
        </h2>
        {filtered.length > COLLAPSED_COUNT && (
          <button type="button" className="link-more" onClick={() => setExpanded((v) => !v)}>
            {expanded ? "접기" : `더보기 (${filtered.length})`}
            <ChevronDown size={15} className={expanded ? "flip" : ""} />
          </button>
        )}
      </div>

      <div className="filter-row">
        <div className="seg-pills" role="tablist" aria-label="타임라인 필터">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={filter === f.key}
              className={filter === f.key ? "active" : ""}
              onClick={() => onFilterChange(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="empty-text timeline-empty">아직 이 시간대에 기록이 없어요.</p>
      ) : (
        <ul className="timeline-list">
          {visible.map((ev) => (
            <li key={ev.id} className={`timeline-item tone-${ev.tone}`}>
              <span className="tl-time num" title={formatRelativeKst(ev.at, overview.generatedAt)}>
                {formatTimeKst(ev.at)}
              </span>
              <span className="tl-dot" aria-hidden="true" />
              <div className="tl-body">
                <div className="tl-title-row">
                  <span className="tl-title">{ev.title}</span>
                  <span className={`tl-badge tone-${ev.tone}`}>{ev.badge}</span>
                </div>
                {ev.detail && <div className="tl-detail">{ev.detail}</div>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
