/**
 * Жест «Свайп — еду на КПП» без DOM: тянуть можно только за ползунок, подтверждает протягивание
 * дальше CONFIRM_SHARE дорожки. Любое другое отпускание (касание надписи, короткий сдвиг) — не
 * подтверждение, а повод показать запасную кнопку «Еду на КПП»: водитель не остаётся без выхода.
 */

/** Протянули дальше этой доли — подтверждено. */
export const CONFIRM_SHARE = 0.7;

export interface SlideStart {
  /** Где палец коснулся дорожки, px (clientX). */
  readonly startX: number;
  /** Сколько ползунок может проехать, px. */
  readonly max: number;
  /** Касание пришлось на сам ползунок: только тогда он едет за пальцем. */
  readonly onKnob: boolean;
}

export type SlideRelease = 'confirm' | 'fallback';

/** Сдвиг ползунка при пальце в точке clientX, px. */
export function slideOffset(start: SlideStart, clientX: number): number {
  if (!start.onKnob) return 0;
  return Math.min(start.max, Math.max(0, clientX - start.startX));
}

/** Палец отпустили в точке clientX: подтверждение или запасная кнопка. */
export function slideRelease(start: SlideStart, clientX: number): SlideRelease {
  return start.max > 0 && slideOffset(start, clientX) >= start.max * CONFIRM_SHARE ? 'confirm' : 'fallback';
}
