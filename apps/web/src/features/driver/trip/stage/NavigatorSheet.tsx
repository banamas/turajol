/**
 * «Навигатор» — маршрут до ворот завода во внешнем навигаторе: 2ГИС (им в Казахстане пользуется
 * большинство водителей), Яндекс Навигатор (приложение) или Яндекс Карты (если навигатора нет).
 * Начальную точку не передаём — навигатор ведёт от того места, где сейчас телефон.
 * Яндекс Навигатор — только на телефоне (на компьютере приложения нет); на Android — intent-ссылкой,
 * которая без приложения открывает Яндекс Карты. Нажатие на него лист не закрывает: если приложение
 * не открылось, водитель тут же выберет другое.
 */
import { ExternalLink, Map as MapIcon, Navigation, Route } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useGateDirections } from '../../hooks/useGateDirections';
import { DriverSheet, ListAnchor, ListGroup } from '../../ui';

/** Ссылка уводит из приложения: новая вкладка, без адреса нашего сервера в Referer. */
const EXTERNAL = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** Телефон или планшет (палец, а не мышь): только там может стоять приложение навигатора. */
function isTouchDevice(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
}

function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

export function NavigatorSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const links = useGateDirections();
  if (!links) return null;
  const naviHref = isAndroid() ? links.yandexNaviAndroid : links.yandexNavi;
  const trailing = <ExternalLink aria-hidden="true" className="size-5 shrink-0 text-ink-subtle" />;
  return (
    <DriverSheet open={open} onClose={onClose} title={t('driver.route.title')} description={t('driver.trip.navigator.lead')}>
      <ListGroup>
        <ListAnchor href={links.twoGis} {...EXTERNAL} icon={Route} title={t('driver.trip.navigator.twoGis')} trailing={trailing} onClick={onClose} />
        {isTouchDevice() && <ListAnchor href={naviHref} icon={Navigation} title={t('driver.trip.navigator.yandexNavi')} trailing={trailing} />}
        <ListAnchor href={links.yandex} {...EXTERNAL} icon={MapIcon} title={t('driver.trip.navigator.yandexMaps')} trailing={trailing} onClick={onClose} />
      </ListGroup>
    </DriverSheet>
  );
}
