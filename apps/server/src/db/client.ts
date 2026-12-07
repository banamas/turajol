/**
 * Подключение к SQLite и применение миграций.
 *
 * Один файл БД на заводском мини-ПК; в тестах — ':memory:'. Все запросы синхронные
 * (better-sqlite3): так проще держать транзакции «визит + журнал + событие» атомарными.
 */
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import type { RunResult } from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import * as schema from './schema';

export type Schema = typeof schema;

/** Корневое подключение (нужно мигратору и для закрытия). */
export type RootDb = BetterSQLite3Database<Schema>;

/**
 * То, с чем работают репозитории: и корневое подключение, и транзакция `db.transaction(tx => …)`.
 * Благодаря этому любой репозиторий можно вызвать внутри транзакции сервиса.
 */
export type Db = BaseSQLiteDatabase<'sync', RunResult, Schema>;

export interface DatabaseHandle {
  /** «Сырой» драйвер — для PRAGMA, бэкапа и закрытия. */
  sqlite: Database.Database;
  db: RootDb;
}

export const IN_MEMORY = ':memory:';

/**
 * Открывает БД и настраивает PRAGMA:
 *  - WAL (только для файла) — читатели не блокируют писателя, SSE и тикеры не мешают друг другу;
 *  - synchronous=NORMAL — безопасно в режиме WAL и в разы быстрее FULL;
 *  - foreign_keys=ON — на случай, если связи появятся в схеме;
 *  - busy_timeout — не падать сразу, если файл занят бэкапом или вторым процессом.
 */
export function openDatabase(file: string = IN_MEMORY): DatabaseHandle {
  const sqlite = new Database(file);
  if (file !== IN_MEMORY) sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('synchronous = NORMAL');
  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}

/** Признак папки миграций drizzle-kit. */
function isMigrationsFolder(dir: string): boolean {
  return existsSync(join(dir, 'meta', '_journal.json'));
}

/**
 * Папка миграций лежит в apps/server/drizzle. Откуда до неё идти, зависит от запуска:
 *  - разработка/тесты: этот файл — src/db/client.ts → ../../drizzle;
 *  - собранный сервер: всё в dist/main.js → ../drizzle;
 *  - запасные варианты от текущего каталога (запуск из корня репозитория или из apps/server).
 */
export function resolveMigrationsFolder(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, '../../drizzle'),
    resolve(here, '../drizzle'),
    resolve(process.cwd(), 'drizzle'),
    resolve(process.cwd(), 'apps/server/drizzle'),
  ];
  const found = candidates.find(isMigrationsFolder);
  if (!found) {
    throw new Error(`Migrations folder not found. Checked: ${candidates.join(', ')}`);
  }
  return found;
}

/** Применяет недостающие миграции (идемпотентно: drizzle ведёт журнал в __drizzle_migrations). */
export function runMigrations(db: RootDb, migrationsFolder: string = resolveMigrationsFolder()): void {
  migrate(db, { migrationsFolder });
}

/** Открыть + мигрировать — то, что нужно и серверу, и тестам. */
export function openMigratedDatabase(file: string = IN_MEMORY): DatabaseHandle {
  const handle = openDatabase(file);
  runMigrations(handle.db);
  return handle;
}
