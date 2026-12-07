/**
 * «Можно заехать раньше»: предложение, а не приказ (правило F1 — без согласия никого не двигаем).
 * Есть обратный отсчёт: окно держится несколько минут, потом уйдёт следующей машине.
 * Отказ ничего не стоит — это сказано прямо на кнопке.
 */
import { endpoints, MINUTE, type VisitDTO } from '@tz/shared';
import { Check, Timer, X } from 'lucide-react';
import { useEffect } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useFormat } from '@/lib/useFormat';
import { useT } from '@/lib/i18n';
import { useApiMutation } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { usePlantNow } from '@/lib/store';
import { toast } from '@/ui';
import type { OfferPrompt } from '../model/prompts';
import { useMarkNotificationsRead } from '../hooks/useNotifications';
import { useWindowLabel } from '../hooks/useVisitView';
import { useCountdownText } from '../trip/call/useCountdownText';
import { DButton, DriverSheet, SheetActions } from '../ui';

export interface OfferSheetProps {
  visit: VisitDTO;
  prompt: OfferPrompt;
  onClose: () => void;
}

export function OfferSheet({ visit, prompt, onClose }: OfferSheetProps) {
  const t = useT();
  const f = useFormat();
  const { settings } = useBootstrap();
  const windowLabel = useWindowLabel();
  const now = usePlantNow(1_000);
  // «Ответьте за 4:32»; на ускоренных часах демо — «Ответьте за 28 мин».
  const countdown = useCountdownText();
  const { mutate: markRead } = useMarkNotificationsRead();
  const slotMs = settings.slotMinutes * MINUTE;
  const offered = windowLabel(prompt.toSlotStart, prompt.toSlotStart + slotMs, now);
  const left = prompt.expiresAt - now;

  const respond = useApiMutation(
    (api, accept: boolean) =>
      api(endpoints.driverOfferRespond, {
        params: { id: visit.id },
        body: { decisionId: prompt.decisionId, accept },
      }),
    {
      invalidate: [qk.driver.current],
      onSuccess: (_result, accept) => {
        markRead([prompt.notification.id]);
        toast.success(accept ? t('driver.offer.accepted', { window: offered }) : t('driver.offer.declined'));
        onClose();
      },
    },
  );

  // Время вышло — предложение больше не действует: закрываем молча, своё окно у водителя осталось.
  const expired = left <= 0;
  useEffect(() => {
    if (expired) markRead([prompt.notification.id]);
  }, [expired, markRead, prompt.notification.id]);

  // «На 30 мин раньше вашего» — выгода одной цифрой, а не два окна рядом для сравнения в уме.
  const gainMs = visit.slotStart === null ? 0 : visit.slotStart - prompt.toSlotStart;
  const lead =
    gainMs > 0
      ? t('driver.offer.lead', { window: offered, diff: f.duration(gainMs) })
      : t('driver.offer.leadNoOwn', { window: offered });

  return (
    <DriverSheet
      open={!expired}
      onClose={onClose}
      title={t('driver.offer.title')}
      description={lead}
      footer={
        <SheetActions>
          <DButton
            block
            icon={<Check />}
            loading={respond.isPending && respond.variables === true}
            disabled={respond.isPending}
            onClick={() => respond.mutate(true)}
          >
            {t('driver.offer.accept')}
          </DButton>
          <DButton
            block
            size="regular"
            variant="secondary"
            icon={<X />}
            loading={respond.isPending && respond.variables === false}
            disabled={respond.isPending}
            onClick={() => respond.mutate(false)}
          >
            {t('driver.offer.decline')}
          </DButton>
        </SheetActions>
      }
    >
      <div className="flex flex-col gap-1 pb-2">
        <p className="d-num inline-flex items-center gap-2 font-semibold text-warning-ink">
          <Timer aria-hidden="true" className="size-6" />
          {t('driver.offer.countdown', { time: countdown(left) })}
        </p>
        <p className="d-caption text-ink-muted">{t('driver.offer.declineHint')}</p>
      </div>
    </DriverSheet>
  );
}
