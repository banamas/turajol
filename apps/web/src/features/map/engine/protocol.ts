/**
 * Протокол pmtiles:// для MapLibre — подложка читается кусками (HTTP Range) из одного файла
 * /map/region.pmtiles на сервере завода. Регистрируется один раз на страницу.
 */
import { addProtocol } from 'maplibre-gl';
import { Protocol } from 'pmtiles';

let registered = false;

export function ensurePmtilesProtocol(): void {
  if (registered) return;
  const protocol = new Protocol();
  addProtocol('pmtiles', protocol.tile);
  registered = true;
}
