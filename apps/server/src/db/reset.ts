/**
 * `npm run db:reset` — пересоздать БД с нуля по пути из конфигурации (DATA_DIR/DB_FILE).
 * «Сейчас» для истории — реальное время: сервер в демо-режиме сам ставит виртуальные часы
 * на сегодня 07:40, а история заканчивается вчера. Перед запуском остановите сервер.
 */
import { DAY } from '@tz/shared';
import { loadConfig } from '../config';
import { recreateDatabase } from './recreate';

const { dbFile } = loadConfig();
const startedAt = performance.now();
const { handle, meta } = recreateDatabase(dbFile, { now: Date.now() });
handle.sqlite.close();

const days = Math.round((meta.historyTo - meta.historyFrom) / DAY);
const ms = Math.round(performance.now() - startedAt);
console.log(`БД пересоздана: ${dbFile}\nИстория: ${days} дн., сид v${meta.version}, ${ms} мс`);
