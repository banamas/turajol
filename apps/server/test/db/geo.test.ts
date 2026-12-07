/**
 * ГИС-слой демо-площадки и маршруты по настоящим дорогам: схема контракта, связность графа
 * проездов, точки завода внутри площадки, маршруты сходятся в воротах.
 */
import { describe, expect, it } from 'vitest';
import { PlantPointDTO, SiteDTO, type LonLat } from '@tz/shared';
import { toPointDTO } from '../../src/db/mappers';
import { pointRows } from '../../src/db/seed/reference';
import { accessRoad, buildRoadRoute, haversineKm, ROUTES_FILE, type RoutesFile } from '../../src/db/seed/geo/roads';
import { buildRouteRows } from '../../src/db/seed/routes';
import { demoSite } from '../../src/db/seed/site/layout';
import { SUPPLIERS } from '../../src/db/seed/world';
import { danglingNodeRefs, loadSiteLayer, parseSiteLayer } from '../../src/db/site-layer';

const site = demoSite();
const latLon = ([lon, lat]: LonLat): [number, number] => [lat, lon];
const inside = ([lon, lat]: LonLat) => {
  const [[w, s], [e, n]] = site.bounds;
  return lon >= w && lon <= e && lat >= s && lat <= n;
};

describe('ГИС-слой демо-площадки', () => {
  it('соответствует контракту SiteDTO', () => {
    expect(() => SiteDTO.parse(site)).not.toThrow();
    expect(site.features.length).toBeGreaterThan(100);
    expect(site.arrivalRadiusM).toBe(1500);
  });

  it('стоит в степи у трассы KAZ01, ≈32 км южнее Караганды', () => {
    const [lon, lat] = site.gate;
    expect(lat).toBeCloseTo(49.4895, 3);
    expect(lon).toBeCloseTo(73.2984, 3);
    const karaganda: [number, number] = [49.8047, 73.1094];
    expect(haversineKm(latLon(site.gate), karaganda)).toBeGreaterThan(30);
    expect(haversineKm(latLon(site.gate), karaganda)).toBeLessThan(45);
  });

  it('все объекты, ворота и съезд — внутри рамки площадки', () => {
    expect(inside(site.gate)).toBe(true);
    expect(inside(site.junction)).toBe(true);
    expect(inside(site.center)).toBe(true);
    for (const f of site.features) {
      if (f.properties.kind === 'geofence') continue; // зона прибытия 1,5 км шире площадки
      const coords =
        f.geometry.type === 'Point'
          ? [f.geometry.coordinates]
          : f.geometry.type === 'LineString'
            ? f.geometry.coordinates
            : f.geometry.coordinates.flat();
      for (const c of coords) expect(inside(c), f.id).toBe(true);
    }
  });

  it('у каждой точки завода есть координаты из слоя, и они внутри площадки', () => {
    for (const row of pointRows()) {
      const dto = PlantPointDTO.parse(toPointDTO({ ...row, sort: row.sort ?? 0 }, site));
      expect(inside([dto.lon, dto.lat]), row.id).toBe(true);
    }
    // Весы и места разгрузки — не в воротах (у них свой объект на слое).
    const wb1 = toPointDTO({ ...pointRows().find((p) => p.id === 'wb1')!, sort: 0 }, site);
    expect(haversineKm([wb1.lat, wb1.lon], latLon(site.gate))).toBeGreaterThan(0.05);
  });

  it('граф проездов связный, все ссылки мест и путей ведут на вершины', () => {
    expect(danglingNodeRefs(site)).toEqual([]);
    const adjacency = new Map<string, string[]>();
    for (const [a, b] of site.graph.edges) {
      adjacency.set(a, [...(adjacency.get(a) ?? []), b]);
      adjacency.set(b, [...(adjacency.get(b) ?? []), a]);
    }
    const seen = new Set([site.slots.junctionNode]);
    const queue = [site.slots.junctionNode];
    while (queue.length > 0) {
      for (const next of adjacency.get(queue.shift()!) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    expect(seen.size).toBe(site.graph.nodes.length);
  });

  it('60 машино-мест на стоянке и места у всех весов и мест разгрузки/погрузки', () => {
    expect(site.slots.parking).toHaveLength(60);
    expect(Object.keys(site.slots.scales).sort()).toEqual(['wb1', 'wb2']);
    const bayIds = pointRows()
      .filter((p) => p.kind === 'unload' || p.kind === 'load')
      .map((p) => p.id)
      .sort();
    expect(Object.keys(site.slots.bays).sort()).toEqual(bayIds);
  });
});

describe('маршруты по настоящим дорогам', () => {
  it('файл маршрутов: по одному маршруту на каждого контрагента, конец — съезд с трассы', () => {
    expect(ROUTES_FILE.routes.map((r) => r.supplierId).sort()).toEqual(SUPPLIERS.map((s) => s.id).sort());
    for (const r of ROUTES_FILE.routes) expect(haversineKm(r.polyline.at(-1)!, latLon(site.junction))).toBeLessThan(0.01);
  });

  it('подъездная дорога: съезд → стоянка → ворота, по прямой вдоль оси площадки', () => {
    const road = accessRoad(site);
    expect(road[0]).toEqual(latLon(site.junction));
    expect(road.at(-1)).toEqual(latLon(site.gate));
    expect(road.length).toBeGreaterThanOrEqual(3);
  });

  it('каждый маршрут заканчивается ровно в site.gate, первая точка — место погрузки', () => {
    for (const row of buildRouteRows()) {
      expect(row.polyline.at(-1)).toEqual(latLon(site.gate));
      const fixture = ROUTES_FILE.routes.find((r) => `route_${r.supplierId}` === row.id)!;
      expect(haversineKm(row.polyline[0]!, fixture.origin)).toBeLessThan(0.1);
      // Съезд с трассы входит в маршрут один раз.
      const atJunction = row.polyline.filter((p) => haversineKm(p, latLon(site.junction)) < 0.001);
      expect(atJunction).toHaveLength(1);
    }
  });

  it('все маршруты и площадка — внутри офлайн-подложки (region.pmtiles: 71,8–75,4° в. д., 46,6–50,3° с. ш.)', () => {
    const covered = ([lat, lon]: readonly [number, number]) => lon >= 71.8 && lon <= 75.4 && lat >= 46.6 && lat <= 50.3;
    for (const row of buildRouteRows()) for (const p of row.polyline) expect(covered(p), row.id).toBe(true);
    for (const corner of site.bounds) expect(covered(latLon(corner))).toBe(true);
  });

  it('маршрут, который не доходит до съезда площадки, не принимается', () => {
    const broken: RoutesFile = {
      ...ROUTES_FILE,
      routes: ROUTES_FILE.routes.map((r) => ({ ...r, polyline: r.polyline.slice(0, -3) })),
    };
    expect(() => buildRoadRoute('sup_north', site, broken)).toThrow(/away from the site junction/);
  });
});

describe('загрузка ГИС-слоя завода (SITE_FILE)', () => {
  it('в демо и без файла — демо-площадка', () => {
    expect(loadSiteLayer('', false)).toEqual({ site, source: 'demo' });
    expect(loadSiteLayer('C:/nowhere/site.json', true).source).toBe('demo');
  });

  it('несуществующий файл вне демо — понятная ошибка', () => {
    expect(() => loadSiteLayer('C:/nowhere/site.json', false)).toThrow(/SITE_FILE not found/);
  });

  it('проверяет JSON, схему и ссылки графа', () => {
    expect(parseSiteLayer(JSON.stringify(site))).toEqual(site);
    expect(() => parseSiteLayer('{', 'site.json')).toThrow(/site\.json: not a valid JSON/);
    expect(() => parseSiteLayer(JSON.stringify({ ...site, gate: 'КПП' }), 'site.json')).toThrow(/does not match SiteDTO/);
    const dangling = { ...site, slots: { ...site.slots, junctionNode: 'no_such_node' } };
    expect(() => parseSiteLayer(JSON.stringify(dangling), 'site.json')).toThrow(/no_such_node/);
  });
});
