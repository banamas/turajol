/**
 * Цвета карты. Три группы:
 *   смысловые (STATE_COLORS) — те же, что в интерфейсе (styles.css): «красный» на карте значит то же, что в панели;
 *   подписи, маршруты, зона прибытия — зависят от темы и подложки (на снимке — белый текст с тёмным ореолом);
 *   «цифровой двойник» (кровли, силосы, склады навалом) — настоящие цвета материалов, одинаковые везде.
 */
export type MapTheme = 'light' | 'dark';
/** Подложка: схема OpenStreetMap (работает без интернета) или спутниковый снимок + дороги и подписи OSM. */
export type BaseLayer = 'scheme' | 'satellite';

export interface SitePalette {
  /** Насыпное основание территории (гравий) — прозрачность над подложкой. */
  readonly groundOpacity: number;
  readonly fence: string;
  readonly roadCasing: string;
  readonly stallLine: string;
  readonly stallTaken: string;
  readonly buildingOutline: string;
  readonly weighbridgeBusy: string;
  readonly hold: string;
  readonly holdLine: string;
  readonly shadow: string;
  readonly shadowOpacity: number;
  readonly text: string;
  readonly textMuted: string;
  readonly halo: string;
  readonly route: string;
  readonly routeCasing: string;
  readonly routeSelected: string;
  readonly origin: { readonly supplier: string; readonly customer: string };
  readonly geofence: string;
  readonly selection: string;
}

export const STATE_COLORS = {
  ok: '#0E9F6E',
  process: '#1F5FAE',
  attention: '#D97706',
  action: '#DC2626',
  neutral: '#5B6B7F',
} as const;

const SCHEME_LIGHT: SitePalette = {
  groundOpacity: 0.95,
  fence: '#4A5A6E',
  roadCasing: '#7D8794',
  stallLine: '#FFFFFF',
  stallTaken: '#8C939C',
  buildingOutline: '#7A848F',
  weighbridgeBusy: '#1F5FAE',
  hold: '#F59E0B',
  holdLine: '#D97706',
  shadow: '#1B2633',
  shadowOpacity: 0.22,
  text: '#1B2A3F',
  textMuted: '#45556B',
  halo: '#FFFFFF',
  route: '#1F5FAE',
  routeCasing: '#FFFFFF',
  routeSelected: '#F2A900',
  origin: { supplier: '#1F5FAE', customer: '#0E7490' },
  geofence: '#1F5FAE',
  selection: '#F2A900',
};

const SCHEME_DARK: SitePalette = {
  ...SCHEME_LIGHT,
  groundOpacity: 0.8,
  fence: '#9FB1C6',
  roadCasing: '#0A1626',
  stallTaken: '#5C6672',
  shadow: '#000000',
  shadowOpacity: 0.35,
  text: '#E4ECF5',
  textMuted: '#B3C1D1',
  halo: '#07111D',
  route: '#5B9BEA',
  routeCasing: '#07111D',
  origin: { supplier: '#3B82F6', customer: '#0891B2' },
  geofence: '#7FB0F0',
};

/** На снимке: подписи белые с тёмным ореолом, маршрут — яркий синий в белой обводке, ограждение — светлое. */
const SATELLITE: SitePalette = {
  ...SCHEME_LIGHT,
  groundOpacity: 0.86,
  fence: '#E9EEF3',
  roadCasing: '#2A2D31',
  shadow: '#0A0F14',
  shadowOpacity: 0.26,
  text: '#FFFFFF',
  textMuted: '#E6ECF2',
  halo: 'rgba(6, 14, 24, 0.88)',
  route: '#2F80ED',
  routeCasing: '#FFFFFF',
  origin: { supplier: '#1F5FAE', customer: '#0E7490' },
  geofence: '#9CC7FF',
};

export function sitePalette(theme: MapTheme, base: BaseLayer = 'scheme'): SitePalette {
  if (base === 'satellite') return SATELLITE;
  return theme === 'dark' ? SCHEME_DARK : SCHEME_LIGHT;
}

/** Материалы кровель и конструкций (цвет стен и крыши одинаков — оттенок даёт освещение 3D). */
export const ROOF_COLORS = {
  metal_light: '#C9CFD5',
  metal_blue: '#7189A3',
  concrete: '#BEB8AD',
  rust: '#8F5638',
  white: '#EEF0F1',
  dome: '#D6D2C9',
  stack: '#B8B2A7',
  stack_red: '#C23B2E',
  stack_white: '#F2F2EF',
  gallery: '#B3BAC2',
  pillar: '#7D838A',
} as const;
export type RoofMaterial = keyof typeof ROOF_COLORS;

/**
 * Как выглядит материал навалом сверху (склады, кузова). Ключ — id материала; для неизвестных
 * берём цвет материала из справочника (он яркий, интерфейсный — поэтому только запасной вариант).
 */
export const MATERIAL_GROUND: Readonly<Record<string, string>> = {
  limestone: '#D3CFC5',
  clay: '#A9704C',
  coal: '#302F2C',
  gypsum: '#ECE9E1',
  iron: '#7C4231',
  clinker: '#57534E',
  cement_bulk: '#BAB9B3',
  cement_bag: '#BAB9B3',
};

/** Шрифты из /map/fonts (Noto Sans: латиница и кириллица, включая казахские буквы). */
export const FONT_REGULAR = ['Noto Sans Regular'];
export const FONT_MEDIUM = ['Noto Sans Medium'];
export const FONT_ITALIC = ['Noto Sans Italic'];
