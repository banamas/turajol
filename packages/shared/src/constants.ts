/**
 * Перечисления предметной области. Единый источник правды для сервера и клиентов.
 * Тексты для людей здесь НЕ хранятся — только коды; переводы живут в i18n клиента
 * и в SMS-шаблонах сервера.
 */

export const LANGS = ['ru', 'kk', 'en'] as const;
export type Lang = (typeof LANGS)[number];

/** Жизненный цикл визита (рейса) грузовика на завод. */
export const VISIT_STATUSES = [
  'booked', // записан на слот
  'en_route', // в пути (водитель нажал «Выехал» или пришёл GPS)
  'arrived', // прибыл в зону ожидания (буферная стоянка / геозона завода)
  'called', // вызван на КПП
  'at_gate', // на КПП, шлагбаум открыт / идёт проверка
  'weigh_in', // первое взвешивание
  'processing', // разгрузка (привоз) или погрузка (вывоз)
  'weigh_out', // второе взвешивание
  'completed', // выехал с территории
  'cancelled', // отменён водителем/диспетчером
  'no_show', // не приехал
  'hold', // задержан (расхождение веса, неизвестный номер и т.п.)
] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

/** Статусы, в которых визит ещё «живой». */
export const ACTIVE_STATUSES: readonly VisitStatus[] = [
  'booked',
  'en_route',
  'arrived',
  'called',
  'at_gate',
  'weigh_in',
  'processing',
  'weigh_out',
  'hold',
];
/** Статусы «на территории завода». */
export const ON_SITE_STATUSES: readonly VisitStatus[] = ['at_gate', 'weigh_in', 'processing', 'weigh_out', 'hold'];
/** Статусы до въезда (ещё не на территории). */
export const PRE_GATE_STATUSES: readonly VisitStatus[] = ['booked', 'en_route', 'arrived', 'called'];
export const FINAL_STATUSES: readonly VisitStatus[] = ['completed', 'cancelled', 'no_show'];

/** Привоз сырья или вывоз продукции. */
export const DIRECTIONS = ['inbound', 'outbound'] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** Как был создан визит. walk_in — приехал без записи (портит KPI «по слотам»). */
export const CHANNELS = ['app', 'sms', 'call', 'dispatcher', 'walk_in'] as const;
export type Channel = (typeof CHANNELS)[number];

export const VEHICLE_TYPES = ['dump_truck', 'tipper_trailer', 'cement_tanker', 'flatbed', 'grain_truck'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export const ROLES = ['driver', 'dispatcher', 'gate', 'scale', 'manager', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export type StaffRole = Exclude<Role, 'driver'>;

export const POINT_KINDS = ['parking', 'gate', 'weighbridge', 'unload', 'load', 'exit'] as const;
export type PointKind = (typeof POINT_KINDS)[number];

export const WEIGHT_VERDICTS = ['ok', 'warning', 'critical'] as const;
export type WeightVerdict = (typeof WEIGHT_VERDICTS)[number];

export const ALERT_TYPES = [
  'weight_discrepancy', // нетто не совпало с накладной
  'tare_anomaly', // тара машины отличается от её истории
  'supplier_bias', // систематические приписки поставщика (CUSUM)
  'late_risk', // высокая вероятность опоздания
  'breakdown', // водитель сообщил о поломке
  'stopped_vehicle', // машина долго стоит в пути
  'unknown_plate', // номер не найден среди записанных
  'low_confidence_read', // камера не уверена в номере
  'stock_low', // сырьё заканчивается
  'silo_full', // склад продукции переполняется
  'no_show', // не приехал
  'call_expired', // вызван, но не подъехал вовремя
  'overstay', // слишком долго на территории
  'overload', // брутто выше законного предела для оси/состава
  'manual_weight', // вес введён вручную
  'reweigh_request', // водитель не согласен с весом — контрольное взвешивание
  'platform_beam', // машина стоит на весах не целиком: ИК-луч платформы перекрыт дольше ~20 с
  'scale_offline', // весовой терминал без связи — очередь этих весов направлена на другие
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export const ALERT_SEVERITIES = ['info', 'warning', 'critical'] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const ALERT_STATUSES = ['open', 'ack', 'resolved'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

/** Виды решений ИИ-планировщика. */
export const AI_DECISION_KINDS = [
  'move_later', // перенос опаздывающего на более поздний слот (место сохраняется)
  'offer_earlier', // освободившийся слот отдан машине, уже ждущей на стоянке
  'release', // слот освобождён (поломка / неявка)
  'call', // вызов следующей машины на КПП
  'priority', // повышение приоритета (дефицит сырья, сохранение приоритета после поломки)
  'no_show', // признан неявкой
] as const;
export type AiDecisionKind = (typeof AI_DECISION_KINDS)[number];

/** Коды причин — клиент переводит их в понятный текст (объяснимый ИИ). */
export const REASON_CODES = [
  'late_predicted', // по GPS/пробкам не успевает (P(опоздания) выше порога два раза подряд)
  'delay_reported', // водитель сам нажал «Опаздываю»
  'early_report', // предупредил заранее (≥60 мин) — приоритет сохранён (правило F2)
  'breakdown', // поломка — слот освобождён, приоритет сохранён
  'breakdown_resolved', // поломку устранил — подобран новый слот
  'slot_freed', // освободилось место — предложено заехать раньше
  'material_urgent', // заводу срочно нужно это сырьё
  'silo_full', // склад продукции переполняется — нужны машины на вывоз
  'standby', // приехал позже льготы — обслуживается в окна (правило F3)
  'aging', // долго ждёт — обслуживается в ближайшее окно (правило F4)
  'gate_free', // весовая свободна — вызов следующего
  'call_expired', // вызвали, но не подъехал
  'no_show', // неявка
  'manual', // решение диспетчера
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

/**
 * suggested — ждёт решения диспетчера (режим suggest);
 * offered — предложено водителю (заехать раньше), ждёт его ответа;
 * applied — применено; rejected — отклонено диспетчером; declined — водитель отказался;
 * expired — водитель не ответил вовремя; reverted — диспетчер отменил применённое.
 */
export const AI_DECISION_STATUSES = ['suggested', 'offered', 'applied', 'rejected', 'declined', 'expired', 'reverted'] as const;
export type AiDecisionStatus = (typeof AI_DECISION_STATUSES)[number];

/**
 * Режим автономности ИИ:
 *  suggest   — всё предлагается диспетчеру (по умолчанию первые недели пилота);
 *  auto_safe — сам переносит только опаздывающего и заполняет окна из ожидающих на стоянке;
 *  auto      — дополнительно сам рассылает предложения «заехать раньше»;
 *  off       — ИИ не вмешивается, только прогнозирует.
 * В любом режиме — журнал решений и отмена в один клик.
 */
export const AI_MODES = ['suggest', 'auto_safe', 'auto', 'off'] as const;
export type AiMode = (typeof AI_MODES)[number];

/** Почему слот рекомендован / не рекомендован. */
export const SLOT_HINTS = ['fits_eta', 'too_early_for_eta', 'low_load', 'high_load', 'full', 'past', 'material_urgent'] as const;
export type SlotHint = (typeof SLOT_HINTS)[number];

/** Ярлыки трёх рекомендованных вариантов записи: «Без очереди», «Ближайший», «Нужен заводу». */
export const SLOT_TAGS = ['no_queue', 'earliest', 'plant_needs'] as const;
export type SlotTag = (typeof SLOT_TAGS)[number];

/** Откуда взят прогноз прибытия. */
export const ETA_SOURCES = ['gps', 'depart_tap', 'schedule', 'none'] as const;
export type EtaSource = (typeof ETA_SOURCES)[number];

export const PLATE_DECISIONS = ['auto_open', 'confirm', 'deny', 'manual'] as const;

/** Виды накладных: э-ТТН из ЕСУТД (обязательность заморожена до 01.06.2027), бумажная ТТН, СНТ из ИС ЭСФ. */
export const WAYBILL_KINDS = ['ettn', 'paper', 'snt'] as const;
export type WaybillKind = (typeof WAYBILL_KINDS)[number];

/** Удобства зоны ожидания — карточка «Где отдохнуть» для водителя. */
export const FACILITY_KINDS = ['parking', 'toilet', 'water', 'cafe', 'shower', 'prayer'] as const;
export type FacilityKind = (typeof FACILITY_KINDS)[number];
export type PlateDecision = (typeof PLATE_DECISIONS)[number];

export const BARRIER_STATES = ['closed', 'opening', 'open', 'closing'] as const;
export type BarrierState = (typeof BARRIER_STATES)[number];

export const SMS_DIRECTIONS = ['out', 'in'] as const;
export const SMS_CHANNELS = ['provider', 'gsm', 'sim'] as const;
export const SMS_STATUSES = ['queued', 'sent', 'delivered', 'failed', 'received'] as const;

/** Уведомления водителю (в приложении + SMS). Текст строится по коду и параметрам. */
export const NOTIFICATION_KINDS = [
  'booked',
  'reminder', // напоминание перед выездом/слотом
  'moved_later', // слот перенесён (опоздание) — место сохранено
  'offer_earlier', // можно заехать раньше
  'called', // проезжайте к КПП
  'call_reminder',
  'call_cancelled', // диспетчер отозвал вызов: ждите на стоянке
  'gate_passed',
  'weighed',
  'completed',
  'cancelled',
  'no_show',
  'breakdown_ack', // приоритет сохранён
  'delay_ack',
  'hold', // задержан на проверке
  'confirm_request', // за 2 ч: подтвердите «Еду», чтобы сохранить место
  'leave_now', // пора выезжать, чтобы успеть
  'stop_check', // машина долго стоит: всё в порядке? [Еду дальше] [Поломка] [Отдыхаю]
  'offer_expired', // предложение заехать раньше истекло
  'reweigh_scheduled', // контрольное взвешивание назначено
  'platform_beam', // колесо на краю весов: встаньте на платформу целиком
  'scale_changed', // весы, на которые ехала машина, не работают — езжайте на другие
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Ручное управление очередью на въезд: первым, на место выше/ниже, вернуть в общий порядок ИИ. */
export const QUEUE_MOVES = ['top', 'up', 'down', 'auto'] as const;
export type QueueMove = (typeof QUEUE_MOVES)[number];

export const STOCK_STATUSES =['ok', 'watch', 'risk', 'critical'] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];

export const DEMO_SCENARIOS = [
  'breakdown', // у машины в пути поломка
  'late_silent', // машина опаздывает и молчит — ИИ замечает по GPS
  'inflated_weight', // приписка веса в накладной
  'supplier_bias', // поставщик систематически приписывает понемногу
  'unknown_plate', // на КПП машина без записи
  'low_confidence', // камера плохо видит номер
  'stock_crisis', // известняк заканчивается — ИИ поднимает приоритет
  'morning_rush', // утренний наплыв без записи
  'axle_off_platform', // машина встала на весы не целиком: колесо на краю, ~45 с
  'scale_link_lost', // весы №1 без связи с терминалом ~45 с — очередь уходит на №2
  'gate_obstacle', // что-то под стрелой КПП ~30 с — стрела не опускается
] as const;
export type DemoScenario = (typeof DEMO_SCENARIOS)[number];

/**
 * Почему вес на весах сейчас нельзя записать по терминалу (ScaleStateDTO.captureBlock):
 * offline — нет связи с терминалом; beam_blocked — перекрыт ИК-луч въезда или выезда (машина
 * стоит не целиком); not_stable — вес ещё колеблется.
 */
export const CAPTURE_BLOCK_REASONS = ['offline', 'beam_blocked', 'not_stable'] as const;
export type CaptureBlockReason = (typeof CAPTURE_BLOCK_REASONS)[number];

/** ИК-луч весовой платформы: у въезда или у выезда. */
export const PLATFORM_BEAMS = ['entry', 'exit'] as const;
export type PlatformBeam = (typeof PLATFORM_BEAMS)[number];
