/**
 * Персоны водителей (ARCHITECTURE §6) и их поведение в рейсе. Числа — из исследования водителей
 * (docs/research/drivers-ux.md): большинство приезжает вовремя, часть заранее, часть опаздывает —
 * одни честно предупреждают, другие молчат; редкие поломки и неявки.
 */
import type { Rng } from './random';
import { weightedPick } from './random';
import type { DriverDevice } from './world';

export const PERSONAS = [
  'punctual',
  'early',
  'late_reporting',
  'late_silent',
  'breakdown',
  'no_show',
] as const;
export type Persona = (typeof PERSONAS)[number];

export const PERSONA_SHARES: readonly (readonly [Persona, number])[] = [
  ['punctual', 0.7],
  ['early', 0.1],
  ['late_reporting', 0.08],
  ['late_silent', 0.07],
  ['breakdown', 0.02],
  ['no_show', 0.03],
];

/** Согласие на «заехать раньше» (research: большинство соглашается, если не надо ничего ломать). */
const OFFER_ACCEPT_P = 0.8;
/** Подтверждение «Еду» на запрос за 2 часа — пунктуальные почти всегда. */
const CONFIRM_P = 0.9;
/** Сколько ответов на предложения заготовить: больше трёх за рейс не бывает. */
const OFFER_DRAWS = 4;

export interface DelayReport {
  /** За сколько минут до начала окна водитель нажимает «Опаздываю». */
  readonly leadMin: number;
  /** Сколько минут он называет (кратно 10, как на кнопках приложения). */
  readonly minutes: number;
}

export interface BreakdownPlan {
  /** Где на маршруте ломается машина, доля пути. */
  readonly atFraction: number;
  /** Через сколько минут после остановки водитель сообщает о поломке. */
  readonly noticeMin: number;
  /** Сколько длится ремонт, мин. */
  readonly repairMin: number;
}

export interface PersonaBehavior {
  readonly persona: Persona;
  /** Фактический приезд к заводу относительно начала окна, мин (минус — раньше). */
  readonly arrivalOffsetMin: number;
  readonly delayReport: DelayReport | null;
  readonly breakdown: BreakdownPlan | null;
  /** Неявка — водитель так и не выезжает. */
  readonly departs: boolean;
  readonly confirmsRequest: boolean;
  /** Ответы на предложения «заехать раньше» по порядку. */
  readonly offerAnswers: readonly boolean[];
}

/**
 * Поведение на рейс. Кнопочный телефон без GPS не даёт ИИ увидеть опоздание, поэтому такой
 * водитель опаздывает «честно» — шлёт «2 60»: иначе его молчание неотличимо от неявки.
 */
export function behaviorFor(persona: Persona, device: DriverDevice, rng: Rng): PersonaBehavior {
  const effective: Persona = persona === 'late_silent' && device === 'sms' ? 'late_reporting' : persona;
  const offerAnswers = Array.from({ length: OFFER_DRAWS }, () => rng.chance(OFFER_ACCEPT_P));
  const base = {
    persona: effective,
    delayReport: null,
    breakdown: null,
    departs: true,
    confirmsRequest: rng.chance(CONFIRM_P),
    offerAnswers,
  };
  switch (effective) {
    case 'punctual':
      return { ...base, arrivalOffsetMin: rng.uniform(-20, 10) };
    case 'early':
      return { ...base, arrivalOffsetMin: rng.uniform(-60, -30) };
    case 'late_reporting': {
      const delay = rng.uniform(50, 90);
      return {
        ...base,
        arrivalOffsetMin: delay,
        delayReport: { leadMin: rng.uniform(60, 90), minutes: Math.round(delay / 10) * 10 },
      };
    }
    case 'late_silent':
      return { ...base, arrivalOffsetMin: rng.uniform(45, 80) };
    case 'breakdown':
      return {
        ...base,
        arrivalOffsetMin: rng.uniform(-15, 5),
        breakdown: {
          atFraction: rng.uniform(0.25, 0.7),
          noticeMin: rng.uniform(2, 5),
          repairMin: rng.uniform(40, 100),
        },
      };
    case 'no_show':
      return { ...base, arrivalOffsetMin: 0, departs: false, confirmsRequest: false };
  }
}

export function drawPersona(rng: Rng): Persona {
  return weightedPick(rng, PERSONA_SHARES);
}
