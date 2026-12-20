// 테스트용 D1 호환 shim: Node 22 내장 node:sqlite 로 migrations/0001_init.sql 과
// D1OpsRepository 의 실제 SQL 을 그대로 검증한다. (프로덕션 코드에는 포함되지 않음)
import { DatabaseSync } from "node:sqlite";

interface RunMeta {
  last_row_id: number;
  changes: number;
}

interface ShimResult<T> {
  results: T[];
  success: true;
  meta: RunMeta;
}

class StmtShim {
  params: unknown[] = [];

  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
  ) {}

  bind(...params: unknown[]): StmtShim {
    const next = new StmtShim(this.db, this.sql);
    next.params = params;
    return next;
  }

  async all<T>(): Promise<ShimResult<T>> {
    const rows = this.db.prepare(this.sql).all(...(this.params as never[])) as T[];
    return { results: rows, success: true, meta: { last_row_id: 0, changes: 0 } };
  }

  async first<T>(): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...(this.params as never[]));
    return (row ?? null) as T | null;
  }

  async run(): Promise<ShimResult<never>> {
    const info = this.db.prepare(this.sql).run(...(this.params as never[]));
    return {
      results: [],
      success: true,
      meta: { last_row_id: Number(info.lastInsertRowid), changes: Number(info.changes) },
    };
  }
}

export class D1Shim {
  private readonly sqlite: DatabaseSync;

  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec("PRAGMA foreign_keys = ON;");
  }

  exec(sql: string): void {
    this.sqlite.exec(sql);
  }

  prepare(sql: string): StmtShim {
    return new StmtShim(this.sqlite, sql);
  }

  async batch(statements: StmtShim[]): Promise<ShimResult<never>[]> {
    const results: ShimResult<never>[] = [];
    for (const stmt of statements) results.push(await stmt.run());
    return results;
  }
}
