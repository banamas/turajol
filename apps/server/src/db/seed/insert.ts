/** Пакетная вставка: десятки тысяч строк истории за доли секунды, в пределах лимита параметров SQLite. */
import { getTableColumns } from 'drizzle-orm';
import type { SQLiteInsertValue, SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { Db } from '../client';

/** SQLITE_MAX_VARIABLE_NUMBER = 32766 (SQLite ≥ 3.32); держимся с запасом. */
const MAX_PARAMS_PER_STATEMENT = 30_000;
const MAX_ROWS_PER_STATEMENT = 500;

export function insertChunked<T extends SQLiteTable>(
  db: Db,
  table: T,
  rows: readonly SQLiteInsertValue<T>[],
): void {
  if (rows.length === 0) return;
  const columns = Object.keys(getTableColumns(table)).length;
  const chunk = Math.max(1, Math.min(MAX_ROWS_PER_STATEMENT, Math.floor(MAX_PARAMS_PER_STATEMENT / columns)));
  for (let i = 0; i < rows.length; i += chunk) {
    db.insert(table)
      .values(rows.slice(i, i + chunk))
      .run();
  }
}
