/**
 * Справочники и настройки завода (GET /api/bootstrap) — загружаются один раз до показа любых экранов,
 * поэтому внутри приложения useBootstrap() всегда возвращает данные синхронно.
 * Обновляются по событиям `settings` и `reset` (RealtimeProvider инвалидирует ['bootstrap']).
 */
import {
  endpoints,
  type Bootstrap,
  type Lang,
  type MaterialDTO,
  type PlantPointDTO,
  type SettingsDTO,
  type SupplierDTO,
} from '@tz/shared';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { api, type ApiError } from './api';
import { localized, useLang } from './i18n';
import { qk } from './queryKeys';
import { liveActions, liveStore } from './store';

export interface BootstrapValue {
  data: Bootstrap;
  settings: SettingsDTO;
  materials: readonly MaterialDTO[];
  points: readonly PlantPointDTO[];
  suppliers: readonly SupplierDTO[];
  routes: Bootstrap['routes'];
  gates: Bootstrap['gates'];
  scales: Bootstrap['scales'];
  facilities: Bootstrap['facilities'];
  lanUrls: readonly string[];
  material(id: string): MaterialDTO | undefined;
  /** Название материала на языке (по умолчанию — текущем); неизвестный id возвращается как есть. */
  materialName(id: string, lang?: Lang): string;
  supplier(id: string): SupplierDTO | undefined;
  supplierName(id: string): string;
  point(id: string): PlantPointDTO | undefined;
  pointName(id: string, lang?: Lang): string;
  gateName(id: string, lang?: Lang): string;
  scaleName(id: string, lang?: Lang): string;
  plantName(lang?: Lang): string;
}

const BootstrapContext = createContext<BootstrapValue | null>(null);

function indexById<T extends { id: string }>(items: readonly T[]): ReadonlyMap<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

/**
 * Часы до первого события SSE берём из bootstrap. Если ответ пришёл из офлайн-кеша,
 * показание часов было верным в момент кеширования — от него и экстраполируем.
 */
function seedClock(data: Bootstrap, validAt: number): void {
  const { clock, connection } = liveStore.getState();
  if (clock === null || connection !== 'online') liveActions.setClock(data.clock, validAt);
}

async function fetchBootstrap(signal: AbortSignal): Promise<Bootstrap> {
  const meta: { cachedAt: number | null } = { cachedAt: null };
  const data = await api(endpoints.bootstrap, {
    signal,
    onMeta: ({ cachedAt }) => {
      meta.cachedAt = cachedAt;
    },
  });
  seedClock(data, meta.cachedAt ?? Date.now());
  return data;
}

function createValue(data: Bootstrap, currentLang: Lang): BootstrapValue {
  const materials = indexById(data.materials);
  const suppliers = indexById(data.suppliers);
  const points = indexById(data.points);
  const gates = indexById(data.gates);
  const scales = indexById(data.scales);
  const nameOf = <T extends { name: Readonly<Record<Lang, string>> }>(
    map: ReadonlyMap<string, T>,
    id: string,
    lang: Lang,
  ): string => {
    const item = map.get(id);
    return item ? localized(item.name, lang) : id;
  };
  return {
    data,
    settings: data.settings,
    materials: data.materials,
    points: data.points,
    suppliers: data.suppliers,
    routes: data.routes,
    gates: data.gates,
    scales: data.scales,
    facilities: data.facilities,
    lanUrls: data.lanUrls,
    material: (id) => materials.get(id),
    materialName: (id, lang = currentLang) => nameOf(materials, id, lang),
    supplier: (id) => suppliers.get(id),
    supplierName: (id) => suppliers.get(id)?.name ?? id,
    point: (id) => points.get(id),
    pointName: (id, lang = currentLang) => nameOf(points, id, lang),
    gateName: (id, lang = currentLang) => nameOf(gates, id, lang),
    scaleName: (id, lang = currentLang) => nameOf(scales, id, lang),
    plantName: (lang = currentLang) => localized(data.settings.plantName, lang),
  };
}

export interface BootstrapProviderProps {
  children: ReactNode;
  /** Что показывать, пока справочники грузятся впервые. */
  fallback: ReactNode;
  /** Экран ошибки, если справочники так и не загрузились (данных из кеша тоже нет). */
  renderError: (error: ApiError, retry: () => void) => ReactNode;
}

export function BootstrapProvider({ children, fallback, renderError }: BootstrapProviderProps) {
  const { lang } = useLang();
  const query = useQuery<Bootstrap, ApiError>({
    queryKey: qk.bootstrap,
    queryFn: ({ signal }) => fetchBootstrap(signal),
    // Справочники меняются только по событию settings/reset — тогда их и перезапросим.
    staleTime: Number.POSITIVE_INFINITY,
  });
  const value = useMemo(() => (query.data ? createValue(query.data, lang) : null), [query.data, lang]);

  if (value) return <BootstrapContext.Provider value={value}>{children}</BootstrapContext.Provider>;
  if (query.isError) return renderError(query.error, () => void query.refetch());
  return fallback;
}

export function useBootstrap(): BootstrapValue {
  const value = useContext(BootstrapContext);
  if (!value) throw new Error('useBootstrap() вызван вне <BootstrapProvider>');
  return value;
}

/** Для компонентов, которые могут оказаться выше BootstrapProvider (аварийные экраны). */
export function useOptionalBootstrap(): BootstrapValue | null {
  return useContext(BootstrapContext);
}
