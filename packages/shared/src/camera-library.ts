/**
 * Библиотека реальных фотографий для демо-камер (Wikimedia Commons, свободные лицензии).
 * Файлы лежат в apps/web/public/camera/. Исходные номера и надписи на фото размыты;
 * казахстанский номер визита накладывается клиентом по plateQuad — углам номера на фото
 * (TL, TR, BR, BL в пикселях изображения).
 *
 * На реальном заводе вместо них — кадры ANPR-камер (CameraSnapshotDTO kind 'url').
 */
import type { VehicleType } from './constants';

export type CameraPhotoView = 'front' | 'overview' | 'scale';

export interface CameraPhoto {
  readonly id: string;
  readonly file: string;
  readonly width: number;
  readonly height: number;
  readonly view: CameraPhotoView;
  /** Каким типам машин подходит кадр (для выбора снимка под визит). */
  readonly suits: readonly VehicleType[];
  readonly plateQuad: readonly (readonly [number, number])[] | null;
  readonly credit: { readonly title: string; readonly author: string; readonly license: string; readonly source: string };
}

export const CAMERA_PHOTOS: readonly CameraPhoto[] = [
  {
    "id": "kamaz-65115-orange",
    "file": "/camera/kamaz-65115-orange.jpg",
    "width": 1280,
    "height": 873,
    "view": "front",
    "suits": [
      "dump_truck",
      "tipper_trailer"
    ],
    "plateQuad": [
      [
        799,
        631
      ],
      [
        930,
        633
      ],
      [
        929,
        666
      ],
      [
        799,
        664
      ]
    ],
    "credit": {
      "title": "Самосвал Камаз-65115.jpg",
      "author": "Алексей ААВ.",
      "license": "CC BY-SA 4.0",
      "source": "https://commons.wikimedia.org/wiki/File:%D0%A1%D0%B0%D0%BC%D0%BE%D1%81%D0%B2%D0%B0%D0%BB_%D0%9A%D0%B0%D0%BC%D0%B0%D0%B7-65115.jpg"
    }
  },
  {
    "id": "kamaz-6520-winter",
    "file": "/camera/kamaz-6520-winter.jpg",
    "width": 1280,
    "height": 793,
    "view": "front",
    "suits": [
      "dump_truck",
      "tipper_trailer"
    ],
    "plateQuad": [
      [
        956,
        586
      ],
      [
        1039,
        582
      ],
      [
        1039,
        607
      ],
      [
        956,
        609
      ]
    ],
    "credit": {
      "title": "Самосвал Камаз-6520.jpg",
      "author": "Алексей ААВ.",
      "license": "CC0",
      "source": "https://commons.wikimedia.org/wiki/File:%D0%A1%D0%B0%D0%BC%D0%BE%D1%81%D0%B2%D0%B0%D0%BB_%D0%9A%D0%B0%D0%BC%D0%B0%D0%B7-6520.jpg"
    }
  },
  {
    "id": "shacman-x3000",
    "file": "/camera/shacman-x3000.jpg",
    "width": 1280,
    "height": 872,
    "view": "front",
    "suits": [
      "dump_truck",
      "tipper_trailer"
    ],
    "plateQuad": [
      [
        1046,
        555
      ],
      [
        1146,
        548
      ],
      [
        1146,
        585
      ],
      [
        1046,
        592
      ]
    ],
    "credit": {
      "title": "2022 Shacman X3000 SX33186W366C.jpg",
      "author": "Throwawayacc222",
      "license": "CC0",
      "source": "https://commons.wikimedia.org/wiki/File:2022_Shacman_X3000_SX33186W366C.jpg"
    }
  },
  {
    "id": "kamaz-blue",
    "file": "/camera/kamaz-blue.jpg",
    "width": 1280,
    "height": 853,
    "view": "front",
    "suits": [
      "dump_truck",
      "tipper_trailer"
    ],
    "plateQuad": [
      [
        843,
        616
      ],
      [
        921,
        611
      ],
      [
        921,
        638
      ],
      [
        843,
        640
      ]
    ],
    "credit": {
      "title": "Moscow, 60-letiya Oktyabrya, Kamaz dump truck, May 2026 01.jpg",
      "author": "Retired electrician",
      "license": "CC0",
      "source": "https://commons.wikimedia.org/wiki/File:Moscow,_60-letiya_Oktyabrya,_Kamaz_dump_truck,_May_2026_01.jpg"
    }
  },
  {
    "id": "daf-xf-tractor",
    "file": "/camera/daf-xf-tractor.jpg",
    "width": 1280,
    "height": 1462,
    "view": "front",
    "suits": [
      "cement_tanker",
      "flatbed",
      "grain_truck"
    ],
    "plateQuad": [
      [
        508,
        1289
      ],
      [
        722,
        1289
      ],
      [
        722,
        1336
      ],
      [
        508,
        1336
      ]
    ],
    "credit": {
      "title": "DAF XF front.jpg",
      "author": "User:MarkusHagenlocher",
      "license": "CC BY-SA 3.0",
      "source": "https://commons.wikimedia.org/wiki/File:DAF_XF_front.jpg"
    }
  },
  {
    "id": "steppe-approach",
    "file": "/camera/steppe-approach.jpg",
    "width": 1024,
    "height": 680,
    "view": "overview",
    "suits": [
      "dump_truck",
      "tipper_trailer"
    ],
    "plateQuad": [
      [
        585,
        420
      ],
      [
        630,
        419
      ],
      [
        630,
        431
      ],
      [
        585,
        432
      ]
    ],
    "credit": {
      "title": "KamAZ dump truck in Kazakhstan.jpg",
      "author": "Mark Pitcher",
      "license": "CC BY 2.0",
      "source": "https://commons.wikimedia.org/wiki/File:KamAZ_dump_truck_in_Kazakhstan.jpg"
    }
  },
  {
    "id": "weighbridge-lane",
    "file": "/camera/weighbridge-lane.jpg",
    "width": 1280,
    "height": 960,
    "view": "scale",
    "suits": [],
    "plateQuad": null,
    "credit": {
      "title": "Dedicated lane for truck weighbridges.jpg",
      "author": "Fumikas Sagisavas",
      "license": "CC0",
      "source": "https://commons.wikimedia.org/wiki/File:Dedicated_lane_for_truck_weighbridges.jpg"
    }
  }
];

/** Кадр «спереди» для типа машины: стабильный выбор по номеру (одна машина — всегда один кадр). */
export function frontPhotoFor(vehicleType: VehicleType, plate: string): CameraPhoto {
  const front = CAMERA_PHOTOS.filter((p) => p.view === 'front');
  const fitting = front.filter((p) => p.suits.includes(vehicleType));
  const pool = fitting.length > 0 ? fitting : front;
  let h = 0;
  for (const ch of plate) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return pool[h % pool.length]!;
}

export function cameraPhoto(id: string): CameraPhoto | null {
  return CAMERA_PHOTOS.find((p) => p.id === id) ?? null;
}
