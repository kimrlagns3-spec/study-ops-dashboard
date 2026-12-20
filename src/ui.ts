import type { Overview } from "../shared/types";

export type TabKey = "stores" | "attendance" | "complaints";
export type TimelineFilterKey = "all" | "attendance" | "complaint" | "kiosk";
export type StoreScopeKey = "all" | "alert";

export interface AlertItem {
  storeId: number;
  storeName: string;
  reason: string;
}

export function collectAlerts(overview: Overview): AlertItem[] {
  const items: AlertItem[] = [];
  for (const s of overview.stores) {
    for (const reason of s.alertReasons) {
      items.push({ storeId: s.store.id, storeName: s.store.shortName, reason });
    }
  }
  return items;
}

export function storeNameMap(overview: Overview): Map<number, string> {
  return new Map(overview.stores.map((s) => [s.store.id, s.store.shortName]));
}
