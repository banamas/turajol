/**
 * Два разных признака, которые раньше были одним «демо»:
 *  - модель завода — работает ли на сервере модель (фоновые машины, модельные весы и камеры).
 *    От неё зависят честные подписи «Модель завода» на цифрах и виртуальный GPS водителя;
 *  - демо-интерфейс — показывать ли элементы для презентации (пульт в меню, плашка «Демо-режим»,
 *    вход без PIN). В режиме показа (SHOWCASE) модель работает, а демо-интерфейс выключен.
 */
import { useBootstrap } from './bootstrap';
import { useClock } from './store';

/** Работает ли модель завода на сервере. */
export function usePlantModel(): boolean {
  const { settings } = useBootstrap();
  return useClock()?.dto.demo ?? settings.demoMode;
}

/** Показывать ли элементы демо-презентации. */
export function useDemoUi(): boolean {
  return useBootstrap().settings.demoMode;
}
