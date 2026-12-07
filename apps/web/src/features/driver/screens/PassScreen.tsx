/**
 * QR-пропуск — запасной путь, если камера на КПП не прочитала номер (грязь, снег, блики).
 * Работает без интернета: рейс хранится в телефоне. Белый фон под QR и в ночной теме — иначе сканер не прочтёт.
 */
import { isPreGateStatus, MINUTE } from '@tz/shared';
import { CalendarPlus, QrCode, SunMedium, WifiOff } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { PlateBadge } from '@/ui';
import { ScreenLayout } from '../components/ScreenLayout';
import { useCurrentVisit } from '../hooks/useCurrentVisit';
import { useWindowLabel } from '../hooks/useVisitView';
import { driverPaths } from '../routes';
import { DButtonLink, DSkeleton, Empty, Note, Panel } from '../ui';

const QR_SIZE = 232;

export function PassScreen() {
  const t = useT();
  const { settings } = useBootstrap();
  const now = usePlantNow(60_000);
  const windowLabel = useWindowLabel();
  const current = useCurrentVisit();
  // Пропуск нужен только до шлагбаума: у завершённого или отменённого рейса его не показываем.
  const latest = current.data?.visit ?? null;
  const visit = latest !== null && isPreGateStatus(latest.status) ? latest : null;

  if (current.data !== undefined && visit === null) {
    return (
      <ScreenLayout
        kind="sub"
        title={t('driver.pass.title')}
        footer={
          <DButtonLink to={driverPaths.book()} block icon={<CalendarPlus />}>
            {t('driver.actions.book')}
          </DButtonLink>
        }
      >
        <Empty icon={QrCode} title={t('driver.pass.empty')} />
      </ScreenLayout>
    );
  }

  let content;
  if (visit === null) content = <DSkeleton className="h-96 rounded-2xl" />;
  else {
    const slotEnd =
      visit.slotEnd ?? (visit.slotStart === null ? null : visit.slotStart + settings.slotMinutes * MINUTE);
    content = (
      <>
        <Panel className="flex flex-col items-center gap-4 py-6 text-center">
          <p className="text-ink-muted">{t('driver.pass.lead')}</p>
          {/* Белое поле вокруг кода — и в ночной теме: сканеру нужен контраст. Без рамки: днём
              код лежит прямо на белой карточке, а не в карточке внутри карточки. */}
          <div className="rounded-lg bg-white p-2">
            <QRCodeSVG
              value={visit.passCode}
              size={QR_SIZE}
              level="M"
              marginSize={2}
              bgColor="#FFFFFF"
              fgColor="#101828"
              title={t('driver.pass.qrLabel', { number: visit.number })}
            />
          </div>
          <PlateBadge plate={visit.plate} size="lg" />
          <div className="flex flex-col gap-0.5">
            <p className="d-title">{t('driver.common.trip', { number: visit.number })}</p>
            {visit.slotStart !== null && slotEnd !== null && (
              <p className="d-num text-ink-muted">{windowLabel(visit.slotStart, slotEnd, now)}</p>
            )}
            <p className="d-caption text-ink-subtle">{t('driver.pass.code', { code: visit.passCode })}</p>
          </div>
        </Panel>
        <div className="flex flex-col gap-2 px-1">
          <Note icon={SunMedium}>{t('driver.pass.brightness')}</Note>
          <Note icon={WifiOff}>{t('driver.pass.offline')}</Note>
        </div>
      </>
    );
  }

  return (
    <ScreenLayout kind="sub" title={t('driver.pass.title')}>
      {content}
    </ScreenLayout>
  );
}
