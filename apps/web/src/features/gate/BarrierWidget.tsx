/**
 * Положение стрелы шлагбаума: тон, значок и «поднята ли» — общее для ответа поста и пульта полосы.
 * Состояние приходит с сервера (событие `gate`): «открывается» и «закрывается» — тоже состояния,
 * поэтому стрела на схеме движется ровно тогда, когда движется настоящий шлагбаум.
 */
import type { BarrierState } from '@tz/shared';
import { LoaderCircle, Lock, LockOpen, type LucideIcon } from 'lucide-react';
import type { Tone } from '@/ui';

/** Закрытый шлагбаум — обычное состояние поста (серый), открытый — машина проезжает (зелёный). */
export const BARRIER_META: Readonly<Record<BarrierState, { tone: Tone; icon: LucideIcon; raised: boolean }>> =
  {
    closed: { tone: 'neutral', icon: Lock, raised: false },
    opening: { tone: 'info', icon: LoaderCircle, raised: true },
    open: { tone: 'success', icon: LockOpen, raised: true },
    closing: { tone: 'info', icon: LoaderCircle, raised: false },
  };
