/**
 * Короткие тексты SMS на русском, казахском (кириллица) и английском.
 *
 * Правила (docs/research/drivers-ux.md): простые слова («окно», «время приезда», без «слот/ETA»),
 * время — 24 ч по заводу, у каждого изменения — причина, цифровые ответы для кнопочного телефона
 * совпадают с разбором команд: «1 — еду, 2 — опаздываю, 3 — поломка».
 * Кириллическая SMS вмещает 70 символов — тексты держим короткими, длинные уходят частями.
 */
import type { I18nText, Lang, NotificationKind, ReasonCode, VisitStatus } from '@tz/shared';
import { formatDate, formatHm, formatPlate, localDateKey, DAY } from '@tz/shared';
import type { NotificationParams } from './notification-params';

export interface TextFormat {
  readonly lang: Lang;
  /** «09:00», «завтра 09:00» или «30.11 09:00» — относительно сегодняшнего дня завода. */
  when(ms: number): string;
  /** «25 040» — тонкие разряды без локали устройства. */
  kg(value: number): string;
  plate(plate: string): string;
  /** Название КПП/весовой на языке водителя. */
  place(id: string): string;
}

const TOMORROW: Readonly<Record<Lang, string>> = { ru: 'завтра', kk: 'ертең', en: 'tomorrow' };

export function createTextFormat(
  lang: Lang,
  utcOffsetMin: number,
  now: number,
  placeName: (id: string) => I18nText | null,
): TextFormat {
  const today = localDateKey(now, utcOffsetMin);
  const tomorrow = localDateKey(now + DAY, utcOffsetMin);
  return {
    lang,
    when(ms) {
      const day = localDateKey(ms, utcOffsetMin);
      const hm = formatHm(ms, utcOffsetMin);
      if (day === today) return hm;
      if (day === tomorrow) return `${TOMORROW[lang]} ${hm}`;
      return `${formatDate(ms, utcOffsetMin).slice(0, 5)} ${hm}`;
    },
    kg(value) {
      const sign = value < 0 ? '−' : '';
      return sign + String(Math.round(Math.abs(value))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    },
    plate: formatPlate,
    place(id) {
      return placeName(id)?.[lang] ?? id;
    },
  };
}

type SmsRenderer<K extends NotificationKind> = (p: NotificationParams<K>, f: TextFormat) => string | null;
type SmsTable = { [K in NotificationKind]: SmsRenderer<K> };

const slotWindow = (from: number, to: number, f: TextFormat) => `${f.when(from)}–${f.when(to).slice(-5)}`;

/** Причина переноса — одно короткое объяснение (объяснимый ИИ, без «ИИ решил»). */
const MOVE_REASON: Readonly<Record<Lang, Partial<Record<ReasonCode, string>>>> = {
  ru: {
    late_predicted: 'По дороге вы не успевали',
    delay_reported: 'Вы сообщили об опоздании',
    early_report: 'Вы предупредили заранее — приоритет сохранён',
    manual: 'Решение диспетчера',
  },
  kk: {
    late_predicted: 'Жолда үлгермейтін едіңіз',
    delay_reported: 'Кешігетініңізді хабарладыңыз',
    early_report: 'Алдын ала ескерттіңіз — басымдық сақталды',
    manual: 'Диспетчердің шешімі',
  },
  en: {
    late_predicted: 'You would not make it in time',
    delay_reported: 'You reported a delay',
    early_report: 'You warned early, priority kept',
    manual: 'Dispatcher decision',
  },
};

const RU: SmsTable = {
  booked: (p, f) =>
    `${p.number}: окно ${slotWindow(p.slotStart, p.slotEnd, f)}. Пропуск ${p.passCode}. 1 — еду, 2 — опаздываю, 3 — поломка`,
  reminder: (p, f) => `Напоминание: окно ${slotWindow(p.slotStart, p.slotEnd, f)}`,
  confirm_request: (p, f) => `Окно ${f.when(p.slotStart)}. Ответьте 1, чтобы сохранить место`,
  leave_now: (p, f) => `Пора выезжать, чтобы успеть к ${f.when(p.slotStart)}`,
  moved_later: (p, f) =>
    p.toSlotStart === null
      ? 'Свободных окон нет — вызовем вас в ближайший просвет'
      : `Окно перенесено на ${f.when(p.toSlotStart)}, место сохранено. ${MOVE_REASON.ru[p.reason] ?? ''}`.trim(),
  offer_earlier: (p, f) => `Можно раньше: окно ${f.when(p.toSlotStart)}. Ответ — в приложении`,
  offer_expired: () => null,
  called: (p, f) => `Проезжайте к ${f.place(p.gateId)}. Ждём до ${f.when(p.expiresAt)}`,
  call_reminder: (p) => (p.expired ? 'Вызов истёк. Вызовем снова, когда весы освободятся' : 'Вас ждут на КПП'),
  call_cancelled: () => 'Вызов на КПП отменён диспетчером. Ждите на стоянке — место в очереди за вами',
  gate_passed: () => null,
  weighed: (p, f) =>
    p.step === 'first' || p.netKg === null
      ? null
      : p.declaredKg === null
        ? `Нетто ${f.kg(p.netKg)} кг`
        : `Нетто ${f.kg(p.netKg)} кг, по накладной ${f.kg(p.declaredKg)}, разница ${f.kg(-(p.diffKg ?? 0))} кг`,
  completed: () => null,
  cancelled: (p) => (p.early ? 'Запись отменена. Спасибо — вы освободили время для коллеги' : 'Запись отменена'),
  no_show: (p, f) =>
    p.slotStart === null
      ? 'Запись закрыта: вы не приехали'
      : `Вы не приехали к ${f.when(p.slotStart)}. Запишитесь снова`,
  breakdown_ack: () => 'Поломка принята, приоритет сохранён на сутки. Когда поедете — ответьте 1',
  delay_ack: (p, f) =>
    p.slotKept && p.slotStart !== null
      ? `Опоздание принято. Окно ${f.when(p.slotStart)} остаётся за вами`
      : p.pending
        ? 'Опоздание принято. Новое окно подтвердит диспетчер'
        : 'Опоздание принято',
  hold: () => 'Машина задержана для проверки. Ожидайте диспетчера',
  stop_check: () => 'Машина стоит. Всё в порядке? 1 — еду, 3 — поломка, ОТДЫХАЮ',
  reweigh_scheduled: (p, f) =>
    p.weighbridgeId === null ? 'Контрольное взвешивание назначено' : `Контрольное взвешивание: ${f.place(p.weighbridgeId)}`,
  platform_beam: (p) =>
    p.move === 'forward'
      ? 'Колесо на краю весов. Проедьте чуть вперёд — встаньте на платформу целиком'
      : 'Колесо за краем весов. Сдайте чуть назад — встаньте на платформу целиком',
  // Названия точек — из справочника («Весовая №1»): глагол в единственном числе.
  scale_changed: (p, f) => `${f.place(p.previousId)} не работает. Заезжайте: ${f.place(p.weighbridgeId)}`,
};

const KK: SmsTable = {
  booked: (p, f) =>
    `${p.number}: уақыт ${slotWindow(p.slotStart, p.slotEnd, f)}. Рұқсат ${p.passCode}. 1 — келемін, 2 — кешігемін, 3 — бұзылдым`,
  reminder: (p, f) => `Еске салу: уақытыңыз ${slotWindow(p.slotStart, p.slotEnd, f)}`,
  confirm_request: (p, f) => `Уақыт ${f.when(p.slotStart)}. Орныңызды сақтау үшін 1 деп жауап беріңіз`,
  leave_now: (p, f) => `${f.when(p.slotStart)} уақытына үлгеру үшін жолға шығыңыз`,
  moved_later: (p, f) =>
    p.toSlotStart === null
      ? 'Бос уақыт жоқ — жақын арада шақырамыз'
      : `Уақытыңыз ${f.when(p.toSlotStart)} болып ауыстырылды, орныңыз сақталды. ${MOVE_REASON.kk[p.reason] ?? ''}`.trim(),
  offer_earlier: (p, f) => `Ертерек келуге болады: ${f.when(p.toSlotStart)}. Жауап — қосымшада`,
  offer_expired: () => null,
  called: (p, f) => `Өткізу пунктіне жүріңіз (${f.place(p.gateId)}). ${f.when(p.expiresAt)} дейін күтеміз`,
  call_reminder: (p) =>
    p.expired ? 'Шақыру уақыты өтті. Таразы босағанда қайта шақырамыз' : 'Сізді өткізу пунктінде күтіп тұр',
  call_cancelled: () => 'Өткізу пунктіне шақыруды диспетчер тоқтатты. Тұрақта күтіңіз — кезектегі орныңыз сақталады',
  gate_passed: () => null,
  weighed: (p, f) =>
    p.step === 'first' || p.netKg === null
      ? null
      : p.declaredKg === null
        ? `Нетто ${f.kg(p.netKg)} кг`
        : `Нетто ${f.kg(p.netKg)} кг, жүкқұжатта ${f.kg(p.declaredKg)}, айырма ${f.kg(-(p.diffKg ?? 0))} кг`,
  completed: () => null,
  cancelled: (p) =>
    p.early ? 'Жазылу тоқтатылды. Әріптесіңізге уақыт босатқаныңызға рахмет' : 'Жазылу тоқтатылды',
  no_show: (p, f) =>
    p.slotStart === null
      ? 'Жазылу жабылды: келмедіңіз'
      : `${f.when(p.slotStart)} уақытына келмедіңіз. Қайта жазылыңыз`,
  breakdown_ack: () => 'Бұзылу қабылданды, басымдық бір тәулікке сақталды. Жолға шыққанда 1 деп жазыңыз',
  delay_ack: (p, f) =>
    p.slotKept && p.slotStart !== null
      ? `Кешігу қабылданды. ${f.when(p.slotStart)} уақыты сізде қалады`
      : p.pending
        ? 'Кешігу қабылданды. Жаңа уақытты диспетчер растайды'
        : 'Кешігу қабылданды',
  hold: () => 'Көлік тексеруге тоқтатылды. Диспетчерді күтіңіз',
  stop_check: () => 'Көлік тұр. Бәрі жақсы ма? 1 — жүрдім, 3 — бұзылдым, ДЕМАЛЫП ЖАТЫРМЫН',
  reweigh_scheduled: (p, f) =>
    p.weighbridgeId === null ? 'Бақылау өлшеуі тағайындалды' : `Бақылау өлшеуі: ${f.place(p.weighbridgeId)}`,
  platform_beam: (p) =>
    p.move === 'forward'
      ? 'Доңғалақ таразының шетінде. Сәл алға жүріңіз — платформаға толық тұрыңыз'
      : 'Доңғалақ таразыдан шығып тұр. Сәл артқа жүріңіз — платформаға толық тұрыңыз',
  scale_changed: (p, f) => `${f.place(p.previousId)} істемейді. Басқа таразыға жүріңіз: ${f.place(p.weighbridgeId)}`,
};

const EN: SmsTable = {
  booked: (p, f) =>
    `${p.number}: window ${slotWindow(p.slotStart, p.slotEnd, f)}. Pass ${p.passCode}. 1 on my way, 2 late, 3 breakdown`,
  reminder: (p, f) => `Reminder: your window ${slotWindow(p.slotStart, p.slotEnd, f)}`,
  confirm_request: (p, f) => `Window ${f.when(p.slotStart)}. Reply 1 to keep your place`,
  leave_now: (p, f) => `Time to leave to make it by ${f.when(p.slotStart)}`,
  moved_later: (p, f) =>
    p.toSlotStart === null
      ? 'No free windows: we will call you into the next gap'
      : `Window moved to ${f.when(p.toSlotStart)}, place kept. ${MOVE_REASON.en[p.reason] ?? ''}`.trim(),
  offer_earlier: (p, f) => `You can come earlier: ${f.when(p.toSlotStart)}. Answer in the app`,
  offer_expired: () => null,
  called: (p, f) => `Drive to ${f.place(p.gateId)}. We wait until ${f.when(p.expiresAt)}`,
  call_reminder: (p) => (p.expired ? 'Call expired. We will call you again when a scale is free' : 'The gate is waiting for you'),
  call_cancelled: () => 'The dispatcher cancelled your call to the gate. Wait at the parking — your place in line is kept',
  gate_passed: () => null,
  weighed: (p, f) =>
    p.step === 'first' || p.netKg === null
      ? null
      : p.declaredKg === null
        ? `Net ${f.kg(p.netKg)} kg`
        : `Net ${f.kg(p.netKg)} kg, waybill ${f.kg(p.declaredKg)}, difference ${f.kg(-(p.diffKg ?? 0))} kg`,
  completed: () => null,
  cancelled: (p) => (p.early ? 'Booking cancelled. Thanks for freeing the time for a colleague' : 'Booking cancelled'),
  no_show: (p, f) =>
    p.slotStart === null ? 'Booking closed: you did not arrive' : `You did not arrive by ${f.when(p.slotStart)}. Please book again`,
  breakdown_ack: () => 'Breakdown noted, priority kept for 24 h. Reply 1 when you are moving again',
  delay_ack: (p, f) =>
    p.slotKept && p.slotStart !== null
      ? `Delay noted. Your window ${f.when(p.slotStart)} is kept`
      : p.pending
        ? 'Delay noted. The dispatcher will confirm a new window'
        : 'Delay noted',
  hold: () => 'Your truck is held for a check. Please wait for the dispatcher',
  stop_check: () => 'Your truck is standing still. All OK? 1 driving, 3 breakdown, RESTING',
  reweigh_scheduled: (p, f) =>
    p.weighbridgeId === null ? 'Control weighing scheduled' : `Control weighing: ${f.place(p.weighbridgeId)}`,
  platform_beam: (p) =>
    p.move === 'forward'
      ? 'A wheel is on the scale edge. Move a little forward to stand fully on the platform'
      : 'A wheel is past the scale edge. Back up a little to stand fully on the platform',
  scale_changed: (p, f) => `${f.place(p.previousId)} is out of service. Drive to ${f.place(p.weighbridgeId)}`,
};

const SMS_TEXTS: Readonly<Record<Lang, SmsTable>> = { ru: RU, kk: KK, en: EN };

/** Текст SMS для уведомления; null — этот вид уходит только в приложение. */
export function renderNotificationSms<K extends NotificationKind>(
  kind: K,
  params: NotificationParams<K>,
  f: TextFormat,
): string | null {
  const render: SmsRenderer<K> = SMS_TEXTS[f.lang][kind];
  return render(params, f);
}

// ───────────────────────────── Ответы на SMS-команды и служебные SMS ─────────────────────────────

const STATUS_WORDS: Readonly<Record<Lang, Readonly<Record<VisitStatus, string>>>> = {
  ru: {
    booked: 'записан',
    en_route: 'в пути',
    arrived: 'на стоянке',
    called: 'вызван на КПП',
    at_gate: 'на КПП',
    weigh_in: 'взвешен на въезде',
    processing: 'разгрузка/погрузка',
    weigh_out: 'взвешен на выезде',
    completed: 'рейс завершён',
    cancelled: 'отменён',
    no_show: 'неявка',
    hold: 'на проверке',
  },
  kk: {
    booked: 'жазылды',
    en_route: 'жолда',
    arrived: 'тұрақта',
    called: 'өткізу пунктіне шақырылды',
    at_gate: 'өткізу пунктінде',
    weigh_in: 'кіруде өлшенді',
    processing: 'түсіру/тиеу',
    weigh_out: 'шығуда өлшенді',
    completed: 'рейс аяқталды',
    cancelled: 'тоқтатылды',
    no_show: 'келмеді',
    hold: 'тексеруде',
  },
  en: {
    booked: 'booked',
    en_route: 'on the way',
    arrived: 'at the parking',
    called: 'called to the gate',
    at_gate: 'at the gate',
    weigh_in: 'weighed in',
    processing: 'unloading/loading',
    weigh_out: 'weighed out',
    completed: 'trip completed',
    cancelled: 'cancelled',
    no_show: 'no-show',
    hold: 'on hold',
  },
};

export interface ReplyParamsMap {
  otp: { code: string };
  help: Record<string, never>;
  not_registered: Record<string, never>;
  no_visit: Record<string, never>;
  status: { number: string; status: VisitStatus; slotStart: number | null; slotEnd: number | null; position: number | null };
  book_need_plate: Record<string, never>;
  book_need_material: Record<string, never>;
  book_options: { options: readonly number[] };
  book_no_slots: Record<string, never>;
  /** Действие выполнено, отдельного SMS-уведомления у него нет. */
  done: Record<string, never>;
  /** Действие невозможно в текущем состоянии визита. */
  not_now: { status: VisitStatus };
}
export type ReplyKey = keyof ReplyParamsMap;

type ReplyTable = { [K in ReplyKey]: (p: ReplyParamsMap[K], f: TextFormat) => string };

const optionsList = (options: readonly number[], f: TextFormat) =>
  options.map((ms, i) => `${i + 1}) ${f.when(ms)}`).join(' ');

const RU_REPLIES: ReplyTable = {
  otp: (p) => `TuraJol: код входа ${p.code}. Никому не сообщайте`,
  help: () => '1 — еду, 2 40 — опаздываю на 40 мин, 3 — поломка, СТАТУС, ОТМЕНА, ЗАПИСЬ 245KZA02 ГЛИНА',
  not_registered: () => 'Номер не найден. Запишитесь: ЗАПИСЬ 245KZA02 ГЛИНА',
  no_visit: () => 'Активной записи нет. Запись: ЗАПИСЬ 245KZA02 ГЛИНА',
  status: (p, f) =>
    [
      `${p.number}: ${STATUS_WORDS.ru[p.status]}`,
      p.slotStart !== null && p.slotEnd !== null ? `окно ${slotWindow(p.slotStart, p.slotEnd, f)}` : null,
      p.position !== null ? `вы ${p.position}-й в очереди` : null,
    ]
      .filter((x) => x !== null)
      .join(', '),
  book_need_plate: () => 'Укажите госномер: ЗАПИСЬ 245KZA02 ГЛИНА',
  book_need_material: () => 'Укажите груз: ЗАПИСЬ 245KZA02 ГЛИНА',
  book_options: (p, f) => `Выберите окно: ${optionsList(p.options, f)}. Ответьте цифрой`,
  book_no_slots: () => 'Свободных окон на этот день нет. Позвоните диспетчеру',
  done: () => 'Принято',
  not_now: (p) => `Сейчас нельзя: рейс ${STATUS_WORDS.ru[p.status]}`,
};

const KK_REPLIES: ReplyTable = {
  otp: (p) => `TuraJol: кіру коды ${p.code}. Ешкімге айтпаңыз`,
  help: () => '1 — келемін, 2 40 — 40 мин кешігемін, 3 — бұзылдым, СТАТУС, БАС ТАРТУ, ЖАЗЫЛУ 245KZA02 САЗ',
  not_registered: () => 'Нөмір табылмады. Жазылу: ЖАЗЫЛУ 245KZA02 САЗ',
  no_visit: () => 'Белсенді жазылу жоқ. Жазылу: ЖАЗЫЛУ 245KZA02 САЗ',
  status: (p, f) =>
    [
      `${p.number}: ${STATUS_WORDS.kk[p.status]}`,
      p.slotStart !== null && p.slotEnd !== null ? `уақыт ${slotWindow(p.slotStart, p.slotEnd, f)}` : null,
      p.position !== null ? `кезекте ${p.position}-ші` : null,
    ]
      .filter((x) => x !== null)
      .join(', '),
  book_need_plate: () => 'Мемлекеттік нөмірді жазыңыз: ЖАЗЫЛУ 245KZA02 САЗ',
  book_need_material: () => 'Жүкті жазыңыз: ЖАЗЫЛУ 245KZA02 САЗ',
  book_options: (p, f) => `Уақытты таңдаңыз: ${optionsList(p.options, f)}. Санмен жауап беріңіз`,
  book_no_slots: () => 'Бұл күнге бос уақыт жоқ. Диспетчерге хабарласыңыз',
  done: () => 'Қабылданды',
  not_now: (p) => `Қазір мүмкін емес: рейс ${STATUS_WORDS.kk[p.status]}`,
};

const EN_REPLIES: ReplyTable = {
  otp: (p) => `TuraJol login code: ${p.code}. Do not share it`,
  help: () => '1 on my way, 2 40 late by 40 min, 3 breakdown, STATUS, CANCEL, BOOK 245KZA02 CLAY',
  not_registered: () => 'Phone not found. To book: BOOK 245KZA02 CLAY',
  no_visit: () => 'No active booking. To book: BOOK 245KZA02 CLAY',
  status: (p, f) =>
    [
      `${p.number}: ${STATUS_WORDS.en[p.status]}`,
      p.slotStart !== null && p.slotEnd !== null ? `window ${slotWindow(p.slotStart, p.slotEnd, f)}` : null,
      p.position !== null ? `you are #${p.position} in line` : null,
    ]
      .filter((x) => x !== null)
      .join(', '),
  book_need_plate: () => 'Add your plate: BOOK 245KZA02 CLAY',
  book_need_material: () => 'Add the cargo: BOOK 245KZA02 CLAY',
  book_options: (p, f) => `Pick a window: ${optionsList(p.options, f)}. Reply with the number`,
  book_no_slots: () => 'No free windows that day. Please call the dispatcher',
  done: () => 'Done',
  not_now: (p) => `Not possible now: trip is ${STATUS_WORDS.en[p.status]}`,
};

const REPLIES: Readonly<Record<Lang, ReplyTable>> = { ru: RU_REPLIES, kk: KK_REPLIES, en: EN_REPLIES };

export function renderReply<K extends ReplyKey>(key: K, params: ReplyParamsMap[K], f: TextFormat): string {
  const render: ReplyTable[K] = REPLIES[f.lang][key];
  return render(params, f);
}
