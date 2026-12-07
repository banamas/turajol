/**
 * «Маршрут до КПП» — пока машина ещё не у завода: 2ГИС в одно касание, рядом — Яндекс Карты.
 * Навигатор откроется отдельно (на телефоне — приложением), маршрут — от того места, где водитель сейчас.
 */
import { ExternalLink, Route } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useGateDirections } from '../hooks/useGateDirections';
import type { NavigatorLinks } from '../model/navigator';
import { ListGroup, ListSplitAnchor } from '../ui';

/** Ссылка уводит из приложения: новая вкладка, без адреса нашего сервера в Referer. */
const EXTERNAL = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** Строка списка — для общего списка действий рейса. */
export function RouteToGateRow({ links }: { links: NavigatorLinks }) {
  const t = useT();
  return (
    <ListSplitAnchor
      href={links.twoGis}
      {...EXTERNAL}
      icon={Route}
      title={t('driver.route.title')}
      subtitle={t('driver.route.opens2gis')}
      // Значок «уйдёт из приложения»; на самых узких экранах (320 px) прячем — место отдаём заголовку,
      // а что откроется, и так сказано в подписи.
      trailing={<ExternalLink aria-hidden="true" className="size-5 shrink-0 text-ink-subtle max-[359px]:hidden" />}
      aside={{ href: links.yandex, ...EXTERNAL, label: t('driver.route.yandex'), 'aria-label': t('driver.route.yandexAria') }}
    />
  );
}

/** Отдельная карточка (экран «Вы записаны»); без ГИС-слоя завода — ничего. */
export function RouteToGateCard() {
  const links = useGateDirections();
  if (links === null) return null;
  return (
    <ListGroup>
      <RouteToGateRow links={links} />
    </ListGroup>
  );
}
