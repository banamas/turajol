/**
 * Минимальные файлы изображений для тестов кадров камеры: настоящие заголовки JPEG (APP0 + SOF0)
 * и PNG (сигнатура + IHDR) с нужными шириной и высотой. Пиксели серверу не нужны.
 */

/** JPEG: SOI, APP0 «JFIF», SOF0 с размером, необязательная «начинка», EOI. */
export function tinyJpeg(width: number, height: number, paddingBytes = 0): Buffer {
  const app0 = Buffer.from([
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  ]);
  const sof0 = Buffer.alloc(19);
  sof0.writeUInt16BE(0xffc0, 0);
  sof0.writeUInt16BE(17, 2);
  sof0.writeUInt8(8, 4);
  sof0.writeUInt16BE(height, 5);
  sof0.writeUInt16BE(width, 7);
  sof0.writeUInt8(3, 9);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof0, Buffer.alloc(paddingBytes), Buffer.from([0xff, 0xd9])]);
}

/** PNG: сигнатура и блок IHDR (CRC серверу не важен). */
export function tinyPng(width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'latin1');
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr.writeUInt8(8, 16);
  ihdr.writeUInt8(2, 17);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr]);
}
