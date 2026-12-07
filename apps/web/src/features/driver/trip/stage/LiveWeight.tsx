/**
 * Живой вес, пока машина на весах: те же цифры, что на табло весовой, и одна строка — что с ним
 * сейчас: «успокаивается», «встаньте целиком», «весы без связи» или «записываем». Водитель не выходит
 * из кабины и видит, что вес принят (или почему ещё нет). Сервер шлёт вес только тех весов,
 * где стоит его машина (api/sse.ts).
 */
import type { ScaleStateDTO, VisitDTO } from '@tz/shared';
import { Scale } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';
import { useOwnScaleReading } from '../../hooks/useVisitView';

type WeightLine = 'stable' | 'settling' | 'beam' | 'offline';

/** «Записываем» — только когда ничто не мешает записи: связь есть, вес ровный, машина целиком на платформе. */
function weightLine(live: ScaleStateDTO): WeightLine {
  if (!live.online || live.captureBlock === 'offline') return 'offline';
  if (live.captureBlock === 'beam_blocked') return 'beam';
  if (live.captureBlock === 'not_stable' || !live.stable) return 'settling';
  return 'stable';
}

const LINE_CLASS: Readonly<Record<WeightLine, string>> = {
  stable: 'text-success-ink',
  settling: 'text-ink-muted',
  beam: 'text-warning-ink',
  offline: 'text-warning-ink',
};

export function LiveWeight({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  const live = useOwnScaleReading(visit);
  // Вес этого заезда уже записан — дальше цифры на табло водителю не нужны (они в фактах рейса).
  if (!live) return null;
  const line = weightLine(live);
  return (
    <section aria-label={t('driver.trip.weight.label')} className="flex items-center gap-4 rounded-xl bg-surface-2 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className={cn('d-caption font-semibold', LINE_CLASS[line])}>{t(`driver.trip.weight.${line}`)}</p>
        <p aria-live="off" className="d-num text-[2rem] font-bold leading-10 text-ink">
          {f.kg(live.kg)}
        </p>
      </div>
      <Scale aria-hidden="true" className="size-8 shrink-0 text-primary-ink" />
    </section>
  );
}
