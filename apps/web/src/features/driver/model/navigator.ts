/**
 * «Маршрут до КПП» во внешнем навигаторе — в одно касание, пока водитель ещё не у завода.
 *
 * Начальную точку не передаём: навигатор сам строит путь от того места, где сейчас телефон,
 * а наш сервер не узнаёт ничего лишнего. Основной навигатор — 2ГИС (им в Казахстане пользуется
 * большинство водителей); запасной — Яндекс Карты, если 2ГИС на телефоне нет или он не нравится.
 * На телефоне с установленным приложением обе https-ссылки открывают приложение, без него — сайт.
 */
import type { LonLat } from '@tz/shared';

export interface NavigatorLinks {
  /** 2ГИС: маршрут «от меня» до точки. */
  twoGis: string;
  /** Яндекс Карты: маршрут «от меня» до точки на машине. */
  yandex: string;
  /** Яндекс Навигатор (приложение): маршрут «от меня» до точки; без приложения ссылка не откроется. */
  yandexNavi: string;
  /**
   * То же для Android: intent-ссылка — нет приложения, Chrome сам откроет Яндекс Карты
   * (browser_fallback_url), а не молчит.
   */
  yandexNaviAndroid: string;
}

/** 6 знаков после запятой — около 10 см: точнее навигатору не нужно, а ссылка короче. */
const DIGITS = 6;

function isValidLonLat([lon, lat]: LonLat): boolean {
  return Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
}

/**
 * Ссылки маршрута до точки [долгота, широта] (порядок GeoJSON, как в ГИС-слое площадки).
 * null — координаты негодные: лучше не показать кнопку, чем отправить водителя в океан.
 */
export function directionsTo(at: LonLat): NavigatorLinks | null {
  if (!isValidLonLat(at)) return null;
  const lon = at[0].toFixed(DIGITS);
  const lat = at[1].toFixed(DIGITS);
  // rtext «~lat,lon»: пустое начало — «от меня»; rtt=auto — на машине. У Яндекса порядок обратный: широта первой.
  const yandex = `https://yandex.kz/maps/?rtext=~${lat},${lon}&rtt=auto`;
  // Схема приложения: lat_to/lon_to — конечная точка, начало — где сейчас телефон.
  const naviQuery = `build_route_on_map?lat_to=${lat}&lon_to=${lon}`;
  return {
    // «|lon,lat»: пустая первая точка — «от моего местоположения»; «|» и «,» закодированы для пути URL.
    twoGis: `https://2gis.kz/directions/points/%7C${lon}%2C${lat}`,
    yandex,
    yandexNavi: `yandexnavi://${naviQuery}`,
    yandexNaviAndroid: `intent://${naviQuery}#Intent;scheme=yandexnavi;package=ru.yandex.yandexnavi;S.browser_fallback_url=${encodeURIComponent(yandex)};end`,
  };
}
