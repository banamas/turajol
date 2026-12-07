/**
 * Перегруз — до выезда с завода, пока ещё можно отгрузить лишнее: на трассе за это штраф 40–1000 МРП.
 * Защищаем деньги водителя — это лучший способ заслужить его доверие к системе.
 * Сколько перегруз — решает сервер при взвешивании (по допустимой массе машины).
 */
import type { DriverNotificationDTO, VisitDTO } from '@tz/shared';
import { TriangleAlert } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { overloadFromNotifications } from '../model/weights';

export interface OverloadWarningProps {
  visit: VisitDTO;
  notifications: readonly DriverNotificationDTO[];
}

export function OverloadWarning({ visit, notifications }: OverloadWarningProps) {
  const t = useT();
  const f = useFormat();
  const excess = overloadFromNotifications(notifications, visit.id);
  if (excess === null || visit.status === 'completed') return null;
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-danger/40 bg-danger-soft p-4">
      <TriangleAlert aria-hidden="true" className="size-6 shrink-0 text-danger-ink" />
      <div className="min-w-0">
        <p className="d-num font-semibold text-danger-ink">
          {t('driver.receipt.overloadTitle', { weight: f.kgAsTonnes(excess) })}
        </p>
        <p className="d-caption mt-0.5 text-ink">{t('driver.receipt.overloadBody')}</p>
      </div>
    </div>
  );
}
