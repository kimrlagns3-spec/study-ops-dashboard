// 한국 시간(KST, UTC+9) 기준 날짜/시간 유틸. Worker 와 브라우저 모두에서 동작한다.
export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function shifted(input: string | number | Date): Date {
  const d = input instanceof Date ? input : new Date(input);
  return new Date(d.getTime() + KST_OFFSET_MS);
}

/** KST 기준 YYYY-MM-DD */
export function kstDateKey(input: string | number | Date = new Date()): string {
  return shifted(input).toISOString().slice(0, 10);
}

/** KST 기준 HH:mm */
export function formatTimeKst(input: string | number | Date): string {
  const iso = shifted(input).toISOString();
  return iso.slice(11, 16);
}

/** KST 기준 오전/오후 h:mm */
export function formatKoreanTime(input: string | number | Date): string {
  const d = shifted(input);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const ampm = h < 12 ? "오전" : "오후";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${h12}:${String(m).padStart(2, "0")}`;
}

/** "12.21 (월)" 형식 */
export function formatDateLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(Date.UTC(y, m - 1, d));
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][date.getUTCDay()];
  return `${String(m).padStart(2, "0")}.${String(d).padStart(2, "0")} (${weekday})`;
}

/** KST 기준 분 단위(0~1439) */
export function kstMinutesOfDay(input: string | number | Date): number {
  const d = shifted(input);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

export function formatWon(amount: number): string {
  return amount.toLocaleString("ko-KR");
}

/** 타임라인 상대 시각: "3분 전" 등 */
export function formatRelativeKst(input: string | number | Date, now: string | number | Date = new Date()): string {
  const diffMs = new Date(now).getTime() - new Date(input).getTime();
  const min = Math.round(diffMs / 60000);
  if (min < 1) return "방금 전";
  if (min < 60) return `${min}분 전`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours}시간 전`;
  return `${Math.floor(hours / 24)}일 전`;
}
