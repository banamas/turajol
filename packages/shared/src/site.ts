/**
 * ГИС-слой площадки завода: план территории в географических координатах.
 *
 * На реальном внедрении этот слой готовит интегратор по исполнительной съёмке / генплану завода
 * (CAD → GeoJSON) и загружает в настройки локального сервера. Клиенты получают его в /api/bootstrap
 * и рисуют поверх картографической подложки (OpenStreetMap).
 *
 * Координаты — GeoJSON: [долгота, широта] (именно в таком порядке!), WGS 84.
 * Маршруты подвоза (RouteDTO.polyline) исторически хранятся как [широта, долгота] — не путать.
 */
import { z } from 'zod';
import { I18nText } from './dto';

/** [долгота, широта] */
export const LonLat = z.tuple([z.number(), z.number()]);
export type LonLat = z.infer<typeof LonLat>;

export const SITE_FEATURE_KINDS = [
  'fence', // ограждение территории (полигон)
  'zone', // функциональная зона: склад сырья, производство, отгрузка (полигон, подложка)
  'building', // здание (полигон, высота для 3D)
  'silo', // силос (полигон-окружность, высота)
  'stack', // дымовая труба (полигон-окружность, высота)
  'stockpile', // открытый склад навалом (полигон)
  'conveyor', // конвейерная галерея (линия)
  'road', // внутренняя дорога (линия, ширина)
  'access_road', // подъездная дорога от трассы (линия, ширина)
  'parking', // буферная стоянка (полигон)
  'stall', // машино-место на стоянке (полигон)
  'lane', // полоса КПП: по записи / без записи / выезд (линия)
  'barrier', // шлагбаум (линия поперёк полосы)
  'gatehouse', // здание КПП
  'camera', // камера распознавания номеров (точка)
  'weighbridge', // платформа автомобильных весов (полигон)
  'bay', // место разгрузки / погрузки (полигон)
  'hold_area', // площадка проверки (полигон)
  'rail', // железнодорожный путь (линия)
  'geofence', // зона прибытия вокруг КПП (полигон-окружность)
] as const;
export type SiteFeatureKind = (typeof SITE_FEATURE_KINDS)[number];

export const GATE_LANES = ['booked', 'walk_in', 'exit'] as const;
export type GateLane = (typeof GATE_LANES)[number];

export const SiteGeometry = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Point'), coordinates: LonLat }),
  z.object({ type: z.literal('LineString'), coordinates: z.array(LonLat) }),
  z.object({ type: z.literal('Polygon'), coordinates: z.array(z.array(LonLat)) }),
]);
export type SiteGeometry = z.infer<typeof SiteGeometry>;

export const SiteFeatureProps = z.object({
  kind: z.enum(SITE_FEATURE_KINDS),
  /** Подпись на карте; null — объект без подписи. */
  name: I18nText.nullable(),
  /** Высота для 3D-вида, м. */
  heightM: z.number().nullable(),
  /** Ширина для дорог и полос, м. */
  widthM: z.number().nullable(),
  /** Связь с точкой завода (весы wb1/wb2, места разгрузки u_*, погрузки l_*, КПП gate1, стоянка parking). */
  pointId: z.string().nullable(),
  /** Сырьё/продукция, к которой относится объект (склады, места разгрузки). */
  materialId: z.string().nullable(),
  lane: z.enum(GATE_LANES).nullable(),
});
export type SiteFeatureProps = z.infer<typeof SiteFeatureProps>;

export const SiteFeature = z.object({
  type: z.literal('Feature'),
  id: z.string(),
  geometry: SiteGeometry,
  properties: SiteFeatureProps,
});
export type SiteFeature = z.infer<typeof SiteFeature>;

/** Место, где может стоять машина: точка и курс (азимут от севера по часовой, градусы). */
export const SiteSpot = z.object({ at: LonLat, headingDeg: z.number() });
export type SiteSpot = z.infer<typeof SiteSpot>;

/**
 * Граф проездов для анимации машин по территории: вершины — перекрёстки и точки остановки,
 * рёбра — проезжие участки (двусторонние). Клиент ищет кратчайший путь между вершинами.
 */
export const SiteGraph = z.object({
  nodes: z.array(z.object({ id: z.string(), at: LonLat })),
  edges: z.array(z.tuple([z.string(), z.string()])),
});
export type SiteGraph = z.infer<typeof SiteGraph>;

/** Места стоянки машин в каждом состоянии визита и вершины графа, к которым они примыкают. */
export const SiteSlots = z.object({
  /** Машино-места буферной стоянки по порядку (60 мест); node — вершина проезда у места. */
  parking: z.array(SiteSpot.extend({ id: z.string(), node: z.string() })),
  /** Очередь перед шлагбаумом по полосам: [0] — у самого шлагбаума. */
  gateQueue: z.object({ booked: z.array(SiteSpot), walk_in: z.array(SiteSpot) }),
  gateNodes: z.object({ booked: z.string(), walk_in: z.string(), exit: z.string() }),
  /** Весы: платформа и ожидание перед ней; nodes — въезд с запада и съезд на восток. */
  scales: z.record(
    z.string(),
    z.object({ platform: SiteSpot, queue: z.array(SiteSpot), westNode: z.string(), eastNode: z.string() }),
  ),
  /** Места разгрузки/погрузки по pointId: само место и очередь к нему. */
  bays: z.record(z.string(), z.object({ spot: SiteSpot, queue: z.array(SiteSpot), node: z.string() })),
  /** Площадка проверки (задержанные машины). */
  hold: z.object({ spots: z.array(SiteSpot), node: z.string() }),
  /** Выезд: путь от весов до трассы. */
  exitPath: z.array(z.string()),
  /** Съезд с трассы и вершины стоянки. */
  junctionNode: z.string(),
  parkingEntryNode: z.string(),
  parkingExitNode: z.string(),
});
export type SiteSlots = z.infer<typeof SiteSlots>;

export const SiteDTO = z.object({
  name: I18nText,
  /** Центр территории и рамка [юго-запад, северо-восток] — для кнопки «К заводу». */
  center: LonLat,
  bounds: z.tuple([LonLat, LonLat]),
  /** Ворота (линия шлагбаумов КПП) — к ним сходятся маршруты и от них считается зона прибытия. */
  gate: LonLat,
  /** Съезд с трассы на подъездную дорогу. */
  junction: LonLat,
  /** Радиус зоны прибытия, м (машина в ней — «прибыла»). */
  arrivalRadiusM: z.number(),
  features: z.array(SiteFeature),
  graph: SiteGraph,
  slots: SiteSlots,
  /** Источник плана площадки (для подписи на карте). */
  source: z.string(),
});
export type SiteDTO = z.infer<typeof SiteDTO>;
