/**
 * Откуда сервер берёт ГИС-слой площадки (SiteDTO).
 *
 * Демо — генплан вымышленного завода у трассы KAZ01 (seed/site/layout.ts): под него построены
 * маршруты сида и симулятор. На реальном заводе интегратор готовит слой по генплану / исполнительной
 * съёмке (CAD → GeoJSON в формате SiteDTO) и указывает файл в SITE_FILE; сервер проверяет его схемой
 * при старте и не запускается с битым слоем — лучше понятная ошибка, чем машины «в поле» на карте.
 */
import { existsSync, readFileSync } from 'node:fs';
import { SiteDTO } from '@tz/shared';
import { z } from 'zod';
import { demoSite } from './seed/site/layout';

export interface SiteLayer {
  readonly site: SiteDTO;
  /** 'file' — слой завода из SITE_FILE, 'demo' — демо-площадка. */
  readonly source: 'file' | 'demo';
}

/**
 * Слой из файла (если путь задан) или демо-площадка. В демо-режиме файл не используется:
 * маршруты и симулятор демо-мира привязаны к воротам демо-площадки.
 */
export function loadSiteLayer(file: string, demo: boolean): SiteLayer {
  if (demo || file === '') return { site: demoSite(), source: 'demo' };
  if (!existsSync(file)) throw new Error(`SITE_FILE not found: ${file}`);
  return { site: parseSiteLayer(readFileSync(file, 'utf8'), file), source: 'file' };
}

/** Проверка слоя: схема контракта и ссылки графа (места стоянки и полосы КПП указывают на вершины). */
export function parseSiteLayer(text: string, origin = 'site layer'): SiteDTO {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new Error(`${origin}: not a valid JSON (${(err as Error).message})`);
  }
  const parsed = SiteDTO.safeParse(json);
  if (!parsed.success) throw new Error(`${origin}: does not match SiteDTO\n${z.prettifyError(parsed.error)}`);
  const missing = danglingNodeRefs(parsed.data);
  if (missing.length > 0) throw new Error(`${origin}: graph has no nodes ${missing.join(', ')}`);
  return parsed.data;
}

/** Вершины, на которые ссылаются места и пути, но которых нет в графе проездов. */
export function danglingNodeRefs(site: SiteDTO): string[] {
  const ids = new Set(site.graph.nodes.map((n) => n.id));
  const { slots } = site;
  const refs = [
    ...site.graph.edges.flat(),
    ...slots.parking.map((p) => p.node),
    ...Object.values(slots.gateNodes),
    ...Object.values(slots.scales).flatMap((s) => [s.westNode, s.eastNode]),
    ...Object.values(slots.bays).map((b) => b.node),
    slots.hold.node,
    ...slots.exitPath,
    slots.junctionNode,
    slots.parkingEntryNode,
    slots.parkingExitNode,
  ];
  return [...new Set(refs.filter((id) => !ids.has(id)))];
}
