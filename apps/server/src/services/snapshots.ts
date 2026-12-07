/**
 * Кадры распознаваний номеров. Снимок, присланный камерой, сервер хранит у себя
 * (<DATA_DIR>/snapshots/<readId>.jpg) — кадр остаётся доказательством въезда, даже когда камера
 * перезаписала свою карту памяти. Отдаёт его маршрут GET /api/snapshots/:readId.jpg (SNAPSHOT_ROUTE:
 * охрана КПП, весовщик и диспетчерская). Демо-кадры и ссылки камер хранятся только описанием
 * в plate_reads.snapshot.
 *
 * Запись кадра не должна останавливать КПП: сбой диска — предупреждение в журнал, распознавание
 * сохраняется без кадра. Старые снимки и снимки удалённых распознаваний чистит prune().
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { CameraSnapshotDTO } from '@tz/shared';
import { snapshotPath, snapshotReadId } from '@tz/shared';
import type { CameraFrame, PlateQuad } from '../adapters';
import type { Logger } from './context';
import { sniffImage, type SnapshotMime } from './snapshot-image';

/** Имя файла снимка на диске — то же, что в пути маршрута (snapshotPath из @tz/shared). */
const FILE_SUFFIX = '.jpg';
/** Сколько хранить снимки камер (по времени файла). */
export const SNAPSHOT_RETENTION_MS = 90 * 24 * 60 * 60_000;

export interface StoredSnapshot {
  bytes: Buffer;
  contentType: SnapshotMime;
}

export class SnapshotStore {
  private readonly dir: string | null;

  /** dir = null — хранилище не настроено (тесты, прогрев): снимки камер не сохраняются. */
  constructor(
    dir: string | null,
    private readonly log: Logger,
  ) {
    this.dir = dir === null ? null : resolve(dir);
  }

  /** Описание кадра для PlateReadDTO; снимок камеры записывается на диск. Не бросает. */
  persist(readId: string, frame: CameraFrame | null): CameraSnapshotDTO | null {
    if (frame === null) return null;
    switch (frame.kind) {
      case 'demo':
        return { kind: 'demo', photoId: frame.photoId, night: frame.night };
      case 'url':
        return { kind: 'url', url: frame.url, width: frame.width, height: frame.height, plateQuad: quadDto(frame.plateQuad) };
      case 'image':
        return this.saveImage(readId, frame);
    }
  }

  /** Снимок для отдачи браузеру; null — нет такого (или имя не похоже на id распознавания). */
  read(readId: string): StoredSnapshot | null {
    const file = this.fileOf(readId);
    if (file === null) return null;
    let bytes: Buffer;
    try {
      bytes = readFileSync(file);
    } catch {
      return null;
    }
    const contentType = sniffImage(bytes);
    return contentType === null ? null : { bytes, contentType };
  }

  /** Убрать снимок (распознавание не записалось). */
  remove(readId: string): void {
    const file = this.fileOf(readId);
    if (file !== null) rmSync(file, { force: true });
  }

  /**
   * Удалить снимки, чьих распознаваний больше нет (сброс демо, чистка журнала), и старше срока
   * хранения. Возвращает число удалённых файлов.
   */
  prune(isKnownRead: (readId: string) => boolean, nowRealMs: number, maxAgeMs = SNAPSHOT_RETENTION_MS): number {
    if (this.dir === null) return 0;
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return 0; // папки ещё нет — нечего чистить
    }
    let removed = 0;
    for (const name of names) {
      const readId = snapshotReadId(name);
      if (readId === null) continue;
      const file = join(this.dir, name);
      const stale = nowRealMs - statSync(file).mtimeMs > maxAgeMs;
      if (stale || !isKnownRead(readId)) {
        rmSync(file, { force: true });
        removed += 1;
      }
    }
    return removed;
  }

  private saveImage(readId: string, frame: Extract<CameraFrame, { kind: 'image' }>): CameraSnapshotDTO | null {
    const file = this.fileOf(readId);
    if (this.dir === null || file === null) {
      this.log.warn({ readId }, 'snapshot storage is not configured: camera frame dropped');
      return null;
    }
    try {
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(file, frame.bytes);
    } catch (err) {
      this.log.error({ err, readId }, 'failed to store camera snapshot');
      return null;
    }
    return {
      kind: 'url',
      url: snapshotPath(readId),
      width: frame.width,
      height: frame.height,
      plateQuad: quadDto(frame.plateQuad),
    };
  }

  /** Путь файла снимка; null — id не наш или путь выходит за папку снимков. */
  private fileOf(readId: string): string | null {
    const fileName = `${readId}${FILE_SUFFIX}`;
    if (this.dir === null || snapshotReadId(fileName) !== readId) return null;
    const file = resolve(this.dir, fileName);
    return file.startsWith(this.dir + sep) ? file : null;
  }
}

function quadDto(quad: PlateQuad | null): [number, number][] | null {
  return quad === null ? null : quad.map(([x, y]) => [x, y]);
}
