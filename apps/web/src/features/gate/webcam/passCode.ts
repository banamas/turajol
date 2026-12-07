/**
 * QR-пропуск водителя → код пропуска для POST /api/gates/:id/pass (PRODUCT.md G-04).
 * В QR может лежать сам код («TZ-7K3P9Q») или ссылка на рейс с кодом в параметре — принимаем оба вида.
 */

const PASS_CODE = /^[A-Za-z0-9_-]{4,64}$/;
const URL_PARAMS = ['pass', 'passCode', 'code'] as const;

function fromUrl(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  for (const name of URL_PARAMS) {
    const value = url.searchParams.get(name);
    if (value) return value;
  }
  const lastSegment = url.pathname.split('/').filter(Boolean).at(-1);
  return lastSegment ? decodeURIComponent(lastSegment) : null;
}

export function passCodeFromQr(data: string): string | null {
  const text = data.trim();
  const code = /^https?:\/\//i.test(text) ? fromUrl(text) : text;
  return code !== null && PASS_CODE.test(code) ? code : null;
}
