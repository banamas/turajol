/**
 * Откуда берётся кадр камеры:
 *  - url  — настоящий снимок ANPR-камеры: показываем как есть, номер уже на нём;
 *  - demo — реальное фото из библиотеки (public/camera), исходный номер на нём размыт,
 *           номер визита накладываем по разметке plateQuad.
 */
import {
  cameraPhoto,
  toLocalParts,
  type CameraPhoto,
  type CameraSnapshotDTO,
  type VehicleType,
} from '@tz/shared';
import { asQuad, type Quad } from './homography';

export interface FrameSource {
  src: string;
  width: number;
  height: number;
  /** Углы номера на кадре (TL, TR, BR, BL) в пикселях фото; null — номер не размечен. */
  quad: Quad | null;
  /** Номер, который накладываем на фото; null — кадр настоящий, номер уже на нём. */
  plate: string | null;
  /** Ночь: ИК-подсветка, ч/б кадр, номер светится. */
  night: boolean;
  /**
   * Снимок настоящей камеры (с сервера или по ссылке камеры): его может уже не быть (удалён по сроку
   * хранения) или он не загрузится — такой кадр сначала загружаем, а потом показываем (useAuthorizedSource).
   * Фото демо-библиотеки лежат рядом с приложением и показываются сразу.
   */
  remote: boolean;
}

/** Кадр события распознавания; null — кадра нет (номер введён вручную, QR, неизвестное фото). */
export function snapshotSource(
  snapshot: CameraSnapshotDTO | null | undefined,
  plate: string,
): FrameSource | null {
  if (!snapshot) return null;
  if (snapshot.kind === 'url') {
    return {
      src: snapshot.url,
      width: snapshot.width,
      height: snapshot.height,
      quad: asQuad(snapshot.plateQuad),
      plate: null,
      night: false,
      remote: true,
    };
  }
  const photo = cameraPhoto(snapshot.photoId);
  return photo ? photoSource(photo, plate, snapshot.night) : null;
}

/** Фото библиотеки; plate — какой номер наложить (null — не накладывать). */
export function photoSource(photo: CameraPhoto, plate: string | null, night: boolean): FrameSource {
  const quad = asQuad(photo.plateQuad);
  return {
    src: photo.file,
    width: photo.width,
    height: photo.height,
    quad,
    plate: quad ? plate : null,
    night,
    remote: false,
  };
}

/**
 * Чей номер наложить на фото обзорной камеры: только машины того типа, что на фото, — номер
 * цементовоза на самосвале выглядит подделкой. null — номер не накладываем, кадр показываем стоп-кадром.
 */
export function overviewPlate(
  photo: CameraPhoto,
  approaching: { plate: string; vehicleType: VehicleType } | null,
): string | null {
  return approaching && photo.suits.includes(approaching.vehicleType) ? approaching.plate : null;
}

/**
 * Ночь для камер, у которых нет снимка с сервера (весовая, обзорная): те же часы, что у сервера
 * для кадров КПП (apps/server/src/adapters/camera/demo-frame.ts) — 20:00–06:00 по заводу,
 * иначе камеры на одном экране были бы в разных режимах.
 */
const NIGHT_FROM_HOUR = 20;
const NIGHT_TO_HOUR = 6;

export function isCameraNight(plantMs: number, utcOffsetMin: number): boolean {
  const { hour } = toLocalParts(plantMs, utcOffsetMin);
  return hour >= NIGHT_FROM_HOUR || hour < NIGHT_TO_HOUR;
}
