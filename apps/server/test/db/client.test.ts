import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { DAY } from '@tz/shared';
import {
  openDatabase,
  openMigratedDatabase,
  resolveMigrationsFolder,
  runMigrations,
} from '../../src/db/client';
import { isSeedStale, recreateDatabase } from '../../src/db/recreate';
import * as kvRepo from '../../src/db/repos/kv';
import { getSeedMeta } from '../../src/db/seed';
import { NOW } from './helpers';

const tempDir = mkdtempSync(join(tmpdir(), 'tz-db-'));

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

const tableNames = (sqlite: ReturnType<typeof openDatabase>['sqlite']) =>
  (sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
    (r) => r.name,
  );

describe('openDatabase / runMigrations', () => {
  it('находит папку миграций drizzle', () => {
    expect(resolveMigrationsFolder().replaceAll('\\', '/')).toMatch(/apps\/server\/drizzle$/);
  });

  it('in-memory: миграции создают все 22 таблицы схемы', () => {
    const { sqlite } = openMigratedDatabase();
    const tables = tableNames(sqlite).filter((t) => !t.startsWith('__') && t !== 'sqlite_sequence');
    expect(tables).toHaveLength(22);
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    sqlite.close();
  });

  it('файл: WAL, NORMAL, busy_timeout; повторные миграции идемпотентны', () => {
    const file = join(tempDir, 'test.db');
    const first = openMigratedDatabase(file);
    expect(first.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(first.sqlite.pragma('synchronous', { simple: true })).toBe(1);
    expect(first.sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
    first.sqlite.close();

    const second = openDatabase(file);
    expect(() => runMigrations(second.db)).not.toThrow();
    expect(tableNames(second.sqlite)).toContain('visits');
    second.sqlite.close();
  });

  it('миграция 0001: у точек нет x/y (геометрия — только в ГИС-слое), старые строки сохраняются', () => {
    // База версии 0000 с точкой в старых координатах схемы 1000×600. Папку копируем по файлам:
    // fs.cpSync в Node 22 на Windows падает на пути с кириллицей («Тура Жол»).
    const source = resolveMigrationsFolder();
    const oldFolder = join(tempDir, 'drizzle-0000');
    mkdirSync(join(oldFolder, 'meta'), { recursive: true });
    copyFileSync(join(source, '0000_init.sql'), join(oldFolder, '0000_init.sql'));
    const journal = JSON.parse(readFileSync(join(source, 'meta', '_journal.json'), 'utf8')) as { entries: unknown[] };
    writeFileSync(
      join(oldFolder, 'meta', '_journal.json'),
      JSON.stringify({ ...journal, entries: journal.entries.slice(0, 1) }),
    );
    const { db, sqlite } = openDatabase();
    runMigrations(db, oldFolder);
    sqlite
      .prepare('INSERT INTO points (id, kind, name_ru, name_kk, name_en, x, y, material_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('gate1', 'gate', 'КПП №1', '№1 өткізу пункті', 'Gate 1', 270, 470, '[]');

    runMigrations(db);
    const columns = (sqlite.prepare('PRAGMA table_info(points)').all() as { name: string }[]).map((c) => c.name);
    expect(columns).not.toContain('x');
    expect(columns).not.toContain('y');
    expect(sqlite.prepare('SELECT id, name_ru FROM points').all()).toEqual([{ id: 'gate1', name_ru: 'КПП №1' }]);
    sqlite.close();
  });
});

describe('recreateDatabase / isSeedStale', () => {
  it('пересоздаёт файл с нуля и засевает; история «сегодняшняя» — не устарела', () => {
    const file = join(tempDir, 'nested', 'demo.db');
    const first = recreateDatabase(file, { now: NOW });
    expect(isSeedStale(first.handle.db, NOW)).toBe(false);
    expect(isSeedStale(first.handle.db, NOW + DAY)).toBe(true);
    first.handle.db.run(sql`DELETE FROM visits`);
    first.handle.sqlite.close();

    const second = recreateDatabase(file, { now: NOW });
    const visits = second.handle.sqlite.prepare('SELECT count(*) AS n FROM visits').get() as { n: number };
    expect(visits.n).toBeGreaterThan(1000);
    expect(second.meta).toEqual(first.meta);
    second.handle.sqlite.close();
  });

  it('БД, засеянная другой версией демо-мира (старые маршруты), устарела', () => {
    const file = join(tempDir, 'old-world.db');
    const { handle } = recreateDatabase(file, { now: NOW });
    const meta = getSeedMeta(handle.db)!;
    expect(isSeedStale(handle.db, NOW)).toBe(false);
    kvRepo.set(handle.db, kvRepo.KV_KEYS.seedMeta, { ...meta, version: meta.version - 1 });
    expect(isSeedStale(handle.db, NOW)).toBe(true);
    handle.sqlite.close();
  });

  it('незасеянная БД считается устаревшей', () => {
    const { db, sqlite } = openMigratedDatabase();
    expect(isSeedStale(db, NOW)).toBe(true);
    sqlite.close();
  });
});
