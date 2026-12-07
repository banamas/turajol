import { describe, expect, it } from 'vitest';
import { CONFIRM_SHARE, slideOffset, slideRelease, type SlideStart } from './slideGesture';

// Дорожка 358 px (экран 390 px), ползунок 56 px и поля по 4 px: ехать ему 294 px.
const MAX = 358 - 56 - 8;

describe('slideGesture', () => {
  it('касание надписи и протягивание до края — не подтверждение, а запасная кнопка', () => {
    const fromLabel: SlideStart = { startX: 211, max: MAX, onKnob: false };
    expect(slideOffset(fromLabel, 380)).toBe(0);
    expect(slideRelease(fromLabel, 380)).toBe('fallback');
  });

  it('за ползунок до конца — подтверждено', () => {
    const fromKnob: SlideStart = { startX: 44, max: MAX, onKnob: true };
    expect(slideOffset(fromKnob, 44 + 500)).toBe(MAX);
    expect(slideRelease(fromKnob, 44 + Math.ceil(MAX * CONFIRM_SHARE))).toBe('confirm');
  });

  it('короткий сдвиг ползунка — запасная кнопка, ползунок не уходит за края', () => {
    const fromKnob: SlideStart = { startX: 44, max: MAX, onKnob: true };
    expect(slideRelease(fromKnob, 44 + 100)).toBe('fallback');
    expect(slideOffset(fromKnob, 0)).toBe(0);
  });

  it('дорожка без места (не измерена) ничего не подтверждает', () => {
    expect(slideRelease({ startX: 0, max: 0, onKnob: true }, 400)).toBe('fallback');
  });
});
