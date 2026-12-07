import type { PlateReadDTO } from '@tz/shared';
import type { Formatter } from '@/lib/format';
import { wasAdmitted } from '../readMeta';
import type { DetectionTone } from './DetectionBox';

/** Цвет рамки распознавания: пропущен — зелёный, ждёт проверки — янтарный, нет записи / отказ — красный. */
export function detectionTone(read: PlateReadDTO): DetectionTone {
  if (wasAdmitted(read)) return 'success';
  if (read.decision === 'confirm') return 'warning';
  return 'danger';
}

/** «245 KZA 02 · 93 %» — подпись к рамке, как в ANPR-просмотрщиках. */
export function detectionLabel(f: Formatter, read: PlateReadDTO): string {
  return `${f.plate(read.plate)} · ${f.percent(read.confidence * 100)}`;
}
