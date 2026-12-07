/**
 * Кадр «завод целиком» для наклонной камеры. fitBounds MapLibre не учитывает наклон и поворот:
 * в перспективе ближний край крупнее дальнего, и завод либо вылезает за экран, либо выходит мелким.
 * Поэтому подбираем центр и масштаб на копии камеры: проецируем точки генплана на экран и
 * несколько раз поправляем масштаб (по размеру рамки) и центр (по её смещению) — сходится за 4–5 шагов.
 */
import { LngLat, Point, type Map as MapLibreMap, type PaddingOptions } from 'maplibre-gl';
import type { LonLat } from '../geo/geodesy';

export interface CameraFit {
  readonly center: LonLat;
  readonly zoom: number;
  readonly bearing: number;
  readonly pitch: number;
}

export interface FitOptions {
  readonly bearing: number;
  readonly pitch: number;
  /** Отступ от краёв видимой области, px. */
  readonly margin: number;
  /** Части карты, закрытые панелями (нижний лист на телефоне). */
  readonly insets: Required<PaddingOptions>;
  readonly maxZoom: number;
  /** Сверху — запас под высокие объекты (труба 110 м в перспективе «торчит» вверх), доля высоты кадра. */
  readonly headroom: number;
}

const ITERATIONS = 6;

export function fitPitched(map: MapLibreMap, points: readonly LonLat[], start: { center: LonLat; zoom: number }, options: FitOptions): CameraFit {
  const tr = map.transform.clone();
  tr.setPadding(options.insets);
  tr.setBearing(options.bearing);
  tr.setPitch(options.pitch);
  let center = start.center;
  let zoom = start.zoom;
  const { width, height } = tr;
  const { insets, margin } = options;
  const rect = {
    left: insets.left + margin,
    right: width - insets.right - margin,
    top: insets.top + margin + height * options.headroom,
    bottom: height - insets.bottom - margin,
  };
  const rectW = Math.max(50, rect.right - rect.left);
  const rectH = Math.max(50, rect.bottom - rect.top);
  for (let i = 0; i < ITERATIONS; i++) {
    tr.setZoom(zoom);
    tr.setCenter(new LngLat(center[0], center[1]));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      const s = tr.locationToScreenPoint(new LngLat(p[0], p[1]));
      minX = Math.min(minX, s.x);
      maxX = Math.max(maxX, s.x);
      minY = Math.min(minY, s.y);
      maxY = Math.max(maxY, s.y);
    }
    const scale = Math.min(rectW / Math.max(1, maxX - minX), rectH / Math.max(1, maxY - minY));
    // Сдвиг: середина рамки объектов → середина видимой области.
    const here = tr.locationToScreenPoint(new LngLat(center[0], center[1]));
    const dx = (minX + maxX) / 2 - (rect.left + rect.right) / 2;
    const dy = (minY + maxY) / 2 - (rect.top + rect.bottom) / 2;
    const moved = tr.screenPointToLocation(new Point(here.x + dx, here.y + dy));
    center = [moved.lng, moved.lat];
    zoom = Math.min(options.maxZoom, zoom + Math.log2(scale) * 0.9);
  }
  return { center, zoom, bearing: options.bearing, pitch: options.pitch };
}
