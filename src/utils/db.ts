import type { Database } from "bun:sqlite";

export function hasColumn(db: Database, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return cols.some((c) => c.name === column);
}

/**
 * Creates a view or trigger, or replaces it only when its stored SQL differs from `createSql`. An unchanged one is never dropped,
 * so a migrate that changes nothing does not touch the schema. Run it inside the migrate transaction, so a reader never sees the
 * object missing between the drop and the create.
 */
export function replaceIfChanged(db: Database, type: "view" | "trigger", name: string, createSql: string): void {
  const sql = createSql.trim().replace(/;$/, "");
  const row = db.query("SELECT sql FROM sqlite_master WHERE type = ? AND name = ?").get(type, name) as { sql: string } | null;
  if (row?.sql === sql) return;
  if (row !== null) db.exec(`DROP ${type.toUpperCase()} ${name}`);
  db.exec(sql);
}
