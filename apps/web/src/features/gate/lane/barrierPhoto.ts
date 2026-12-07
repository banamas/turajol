/**
 * Фото въезда в промзону для карточки «Шлагбаум и датчики полосы»: камера смотрит вдоль въезда,
 * стрела перекрывает дорогу поперёк, за ней — портальный кран и контейнеры. Снимок — Wikimedia
 * Commons (CC BY-SA 3.0, автор указан в «Фото: Wikimedia Commons»).
 * Стрела (вместе с подвесной опорой) вырезана в отдельный слой (terminal-boom.png), фон под ней
 * дорисован (terminal-base.jpg) — поэтому на фото поднимается и опускается настоящая стрела.
 * Все координаты — в пикселях исходного фото 1280×854.
 */
export const BARRIER_PHOTO = {
  id: 'terminal-entry',
  file: '/gate/terminal-base.jpg',
  boomFile: '/gate/terminal-boom.png',
  width: 1280,
  height: 854,
  /** Где лежит слой стрелы в опущенном положении. */
  boom: { x: 541, y: 596, width: 466, height: 92 },
  /** Ось поворота — на тумбе справа. Стрела смотрит влево, поэтому поднимается по часовой стрелке. */
  pivot: { x: 1015, y: 605 },
  raisedDeg: 86,
  /** Кадр карточки 16:9: въезд, тумба, кран и место под поднятую стрелу. */
  view: { y: 96, height: 720 },
  credit: {
    title: 'Dörpen - Industriestraße - DUK 09 ies.jpg',
    author: 'Frank Vincentz',
    license: 'CC BY-SA 3.0',
    source: 'https://commons.wikimedia.org/wiki/File:D%C3%B6rpen_-_Industriestra%C3%9Fe_-_DUK_09_ies.jpg',
  },
} as const;
