/**
 * Адреса приложения водителя на пульте: QR для жюри — обычный /driver в локальной сети,
 * ссылка ведущего — режим показа (?demo=1, раздел «Для показа» в профиле).
 */
import { describe, expect, it } from 'vitest';
import { readPresenterFlag } from '../driver/lib/presenter';
import { driverAppUrl, PRESENTER_DRIVER_PATH } from './driverUrl';

describe('driverAppUrl — QR для жюри', () => {
  it('с localhost берёт адрес в локальной сети: телефон жюри не откроет localhost', () => {
    const url = driverAppUrl(['http://192.168.1.10:8080/'], { origin: 'http://localhost:8080', hostname: 'localhost' });
    expect(url).toBe('http://192.168.1.10:8080/driver');
  });

  it('открыто по адресу в сети — его и берём; сети нет — текущий адрес', () => {
    expect(driverAppUrl(['http://10.0.0.5:8080'], { origin: 'http://172.20.10.2:8080', hostname: '172.20.10.2' })).toBe(
      'http://172.20.10.2:8080/driver',
    );
    expect(driverAppUrl([], { origin: 'http://127.0.0.1:8080', hostname: '127.0.0.1' })).toBe('http://127.0.0.1:8080/driver');
  });

  it('без режима показа: у члена жюри раздела «Для показа» нет', () => {
    const url = new URL(driverAppUrl(['http://192.168.1.10:8080'], { origin: 'http://localhost:8080', hostname: 'localhost' }));
    expect(url.search).toBe('');
    expect(readPresenterFlag(url.search, null)).toBe(false);
  });
});

describe('PRESENTER_DRIVER_PATH — ссылка ведущего', () => {
  it('открывает приложение водителя в режиме показа', () => {
    const url = new URL(PRESENTER_DRIVER_PATH, 'http://localhost:8080');
    expect(url.pathname).toBe('/driver');
    expect(readPresenterFlag(url.search, null)).toBe(true);
  });
});
