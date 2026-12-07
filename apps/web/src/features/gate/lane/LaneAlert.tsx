/**
 * Неисправность полосы — крупно, над ответом поста: панель датчиков ниже камер и на ноутбуке
 * охраны часто за краем экрана, а препятствие под стрелой нельзя пропустить.
 * Что случилось → чем грозит → что сделать (DATA_PRINCIPLES §5), ссылка — к датчикам полосы.
 */
import { ArrowDown, Construction, Unplug } from 'lucide-react';
import { useT } from '@/lib/i18n';
import type { LaneFault } from './gateSensors';

const ICON = { obstacle: Construction, controllerOffline: Unplug } as const;

export function LaneAlert({ fault }: { fault: LaneFault }) {
  const t = useT();
  const Icon = ICON[fault];
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border-2 border-danger bg-danger-soft px-4 py-3 text-danger-ink"
    >
      <Icon aria-hidden="true" className="size-7 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-lg font-extrabold leading-snug">{t(`gate.laneAlert.${fault}.title`)}</p>
        <p className="text-sm font-medium leading-snug">{t(`gate.laneAlert.${fault}.text`)}</p>
      </div>
      <a
        href="#gate-lane"
        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-sm font-semibold underline-offset-2 hover:underline"
      >
        {t('gate.laneAlert.toSensors')}
        <ArrowDown aria-hidden="true" className="size-4" />
      </a>
    </div>
  );
}
