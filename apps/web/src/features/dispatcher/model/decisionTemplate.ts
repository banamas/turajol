/**
 * Из каких частей словаря «reasons» собрать объяснение решения ИИ:
 *   «{действие}: {причина}. {гарантия}»
 *
 * Чистая функция: решает только, КАКОЙ вариант текста взять. Сервер может прислать не все параметры
 * (например, решение из истории без etaAt) — тогда берём вариант без них, а не показываем «{eta}».
 * Варианты типизированы ключами русского словаря: опечатка в ключе — ошибка компиляции.
 */
import type { AiDecisionDTO, AiDecisionKind, AiDecisionStatus, ReasonCode } from '@tz/shared';
import type reasonsRu from '@/lib/i18n/locales/ru/reasons';

export type ActionVariant = keyof typeof reasonsRu.done;
export type BecauseVariant = keyof typeof reasonsRu.because;
export type GuaranteeKey = keyof typeof reasonsRu.guarantee;

/** Параметры, которые подставляются в текст (уже отформатированные). */
export type DecisionParamName =
  | 'plate'
  | 'from'
  | 'to'
  | 'eta'
  | 'risk'
  | 'delay'
  | 'waiting'
  | 'arrival'
  | 'late'
  | 'material'
  | 'hours';

export interface DecisionTemplate {
  /** done — уже сделано («Перенёс…»), propose — предложение диспетчеру («Перенести…»). */
  readonly form: 'done' | 'propose';
  readonly action: ActionVariant;
  readonly because: BecauseVariant;
  readonly guarantee: GuaranteeKey | null;
}

const PROPOSAL_STATUSES: readonly AiDecisionStatus[] = ['suggested', 'rejected'];

type DecisionShape = Pick<AiDecisionDTO, 'kind' | 'reason' | 'status' | 'fromSlotStart' | 'toSlotStart'>;

function actionVariant(d: DecisionShape): ActionVariant {
  const hasFrom = d.fromSlotStart !== null;
  const hasTo = d.toSlotStart !== null;
  switch (d.kind) {
    case 'move_later':
      if (!hasTo) return 'move_later_standby';
      return hasFrom ? 'move_later' : 'move_later_to';
    case 'offer_earlier':
      if (!hasTo) return 'offer_earlier_plain';
      return hasFrom ? 'offer_earlier' : 'offer_earlier_fill';
    case 'release':
      return hasFrom ? 'release' : 'release_plain';
    case 'call':
      return d.reason === 'call_expired' ? 'call_expired' : 'call';
    case 'priority':
      // Новое окно — только после поломки; при дефиците сырья окно не меняется (from === to).
      return hasTo && d.toSlotStart !== d.fromSlotStart ? 'priority_slot' : 'priority';
    case 'no_show':
      return hasFrom ? 'no_show' : 'no_show_plain';
  }
}

interface BecauseOption {
  readonly key: BecauseVariant;
  readonly needs: readonly DecisionParamName[];
}

/** Варианты причины — от самого подробного к самому простому; последний не требует параметров. */
const BECAUSE_OPTIONS: Readonly<Record<ReasonCode, readonly BecauseOption[]>> = {
  late_predicted: [
    { key: 'late_predicted', needs: ['eta', 'risk'] },
    { key: 'late_predicted_eta', needs: ['eta'] },
    { key: 'late_predicted_plain', needs: [] },
  ],
  delay_reported: [
    { key: 'delay_reported', needs: ['delay'] },
    { key: 'delay_reported_plain', needs: [] },
  ],
  early_report: [
    { key: 'early_report', needs: ['delay'] },
    { key: 'early_report_plain', needs: [] },
  ],
  breakdown: [{ key: 'breakdown', needs: [] }],
  breakdown_resolved: [
    { key: 'breakdown_resolved', needs: ['arrival'] },
    { key: 'breakdown_resolved_plain', needs: [] },
  ],
  slot_freed: [
    { key: 'slot_freed_waiting', needs: ['waiting'] },
    { key: 'slot_freed_eta', needs: ['eta'] },
    { key: 'slot_freed', needs: [] },
  ],
  material_urgent: [
    { key: 'material_urgent_hours', needs: ['material', 'hours'] },
    { key: 'material_urgent_material', needs: ['material'] },
    { key: 'material_urgent', needs: [] },
  ],
  silo_full: [
    { key: 'silo_full_material', needs: ['material'] },
    { key: 'silo_full', needs: [] },
  ],
  standby: [
    { key: 'standby_late', needs: ['late'] },
    { key: 'standby', needs: [] },
  ],
  aging: [
    { key: 'aging', needs: ['waiting'] },
    { key: 'aging_plain', needs: [] },
  ],
  gate_free: [
    { key: 'gate_free_waiting', needs: ['waiting'] },
    { key: 'gate_free', needs: [] },
  ],
  call_expired: [{ key: 'call_expired', needs: [] }],
  no_show: [{ key: 'no_show', needs: [] }],
  manual: [{ key: 'manual', needs: [] }],
};

function becauseVariant(reason: ReasonCode, has: (name: DecisionParamName) => boolean): BecauseVariant {
  const options = BECAUSE_OPTIONS[reason];
  const fit = options.find((option) => option.needs.every(has));
  // Последний вариант без параметров есть у каждой причины — find его всегда найдёт.
  return (fit ?? options[options.length - 1]!).key;
}

/** Какую гарантию справедливости назвать (research §2.4: F1–F4). */
export function guaranteeFor(kind: AiDecisionKind, reason: ReasonCode): GuaranteeKey | null {
  if (reason === 'manual') return null;
  switch (kind) {
    case 'move_later':
      return reason === 'early_report' ? 'priority_kept' : 'place_kept';
    case 'offer_earlier':
      return reason === 'slot_freed' ? 'driver_decides' : 'no_one_later';
    case 'release':
      if (reason === 'breakdown') return 'breakdown_priority';
      return reason === 'standby' ? 'standby_gaps' : null;
    case 'priority':
      return reason === 'breakdown_resolved' ? 'breakdown_resumed' : 'no_one_later';
    case 'call':
      return reason === 'call_expired' ? 'call_next' : null;
    case 'no_show':
      return 'window_freed';
  }
}

export function pickDecisionTemplate(d: DecisionShape, has: (name: DecisionParamName) => boolean): DecisionTemplate {
  return {
    form: PROPOSAL_STATUSES.includes(d.status) ? 'propose' : 'done',
    action: actionVariant(d),
    because: becauseVariant(d.reason, has),
    guarantee: guaranteeFor(d.kind, d.reason),
  };
}
