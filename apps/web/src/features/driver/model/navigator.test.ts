import type { LonLat } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { directionsTo } from './navigator';

/** Ворота КПП где-то под Шымкентом: [долгота, широта]. */
const GATE: LonLat = [69.5901234, 42.3412346];

describe('directionsTo', () => {
  it('2ГИС: маршрут «от меня» — пустая первая точка, затем долгота и широта', () => {
    const links = directionsTo(GATE);
    expect(links?.twoGis).toBe('https://2gis.kz/directions/points/%7C69.590123%2C42.341235');
    // Расшифровка пути — ровно «|долгота,широта».
    const path = new URL(links!.twoGis).pathname.split('/').pop()!;
    expect(decodeURIComponent(path)).toBe('|69.590123,42.341235');
  });

  it('Яндекс Карты: «~широта,долгота» на машине — порядок у Яндекса обратный', () => {
    const url = new URL(directionsTo(GATE)!.yandex);
    expect(url.origin).toBe('https://yandex.kz');
    expect(url.searchParams.get('rtext')).toBe('~42.341235,69.590123');
    expect(url.searchParams.get('rtt')).toBe('auto');
  });

  it('Яндекс Навигатор: приложение строит маршрут «от меня» до ворот', () => {
    expect(directionsTo(GATE)?.yandexNavi).toBe('yandexnavi://build_route_on_map?lat_to=42.341235&lon_to=69.590123');
  });

  it('Яндекс Навигатор на Android: intent с запасной ссылкой на Яндекс Карты', () => {
    const links = directionsTo(GATE)!;
    expect(links.yandexNaviAndroid.startsWith('intent://build_route_on_map?lat_to=42.341235&lon_to=69.590123#Intent;')).toBe(true);
    expect(links.yandexNaviAndroid).toContain('scheme=yandexnavi;package=ru.yandex.yandexnavi;');
    const fallback = /S\.browser_fallback_url=([^;]+);end$/.exec(links.yandexNaviAndroid)?.[1];
    expect(decodeURIComponent(fallback ?? '')).toBe(links.yandex);
  });

  it('западное и южное полушарие — со знаком минус, без лишнего кодирования', () => {
    const links = directionsTo([-0.5, -33.25]);
    expect(links?.twoGis).toBe('https://2gis.kz/directions/points/%7C-0.500000%2C-33.250000');
    expect(new URL(links!.yandex).searchParams.get('rtext')).toBe('~-33.250000,-0.500000');
  });

  it('негодные координаты — ссылки нет (кнопку не показываем)', () => {
    expect(directionsTo([Number.NaN, 42])).toBeNull();
    expect(directionsTo([69, Number.POSITIVE_INFINITY])).toBeNull();
    expect(directionsTo([181, 42])).toBeNull();
    // Широта и долгота перепутаны местами: широта 69,59 ещё возможна, а 95 — уже нет.
    expect(directionsTo([42.34, 95])).toBeNull();
  });
});
