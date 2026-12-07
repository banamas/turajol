/**
 * Параметры алгоритмов по умолчанию — единственное место, где живут «магические числа» домена.
 * Источник формул и значений: docs/research/algorithms.md (номера разделов указаны у групп).
 *
 * Все функции домена принимают нужную группу параметров последним аргументом со значением
 * по умолчанию отсюда, поэтому тесты и пилот могут подменять отдельные числа:
 *   eta(…, { ...DEFAULT_PARAMS.eta, lateP: 0.7 })
 *
 * Единицы: метры, секунды или миллисекунды (суффиксы M, S, Ms, Min, H в именах), вероятности 0..1.
 */
import { DAY, HOUR, MINUTE } from '@tz/shared';

/** Прогноз прибытия (research 1.1–1.6). */
export interface EtaParams {
  /** Скорость профиля маршрута до обучения, км/ч (≈14 м/с). */
  readonly priorSpeedKmh: number;
  /** Нижняя граница скорости в интеграторе, м/с — защита от деления на ноль в пробке. */
  readonly minSpeedMs: number;
  /** Верхняя граница наблюдаемой скорости, м/с — отбрасываем «прыжки» GPS. */
  readonly maxSpeedMs: number;
  /** Постоянная времени EMA скорости, с. */
  readonly speedEmaTauS: number;
  /** Минимальный интервал между пингами для оценки скорости, с. */
  readonly minPingIntervalS: number;
  /** Скорость прогресса, ниже которой EMA не обновляется (стоим), м/с. */
  readonly minProgressSpeedMs: number;
  /** Шаг интегрирования остатка пути, м. */
  readonly chunkM: number;
  /** Масштаб, на котором текущая скорость перестаёт влиять на прогноз, м. */
  readonly nearTermDecayM: number;
  /** Пробки учитываются только на ближайших метрах маршрута. */
  readonly trafficRangeM: number;
  readonly trafficMin: number;
  readonly trafficMax: number;
  /** Через сколько кэшированный коэффициент пробок плавно возвращается к 1, мс. */
  readonly trafficTtlMs: number;
  /** Ожидаемые остановки по умолчанию, мин на км (обучается по маршруту). */
  readonly defaultStopRateMinPerKm: number;
  /** Типичная длительность остановки — добавляем остаток, если машина стоит сейчас, мин. */
  readonly medianStopMin: number;
  /** Абсолютная неопределённость прогноза σ₀, мин. */
  readonly sigma0Min: number;
  /** κ² по умолчанию (κ = 0.12) — относительная ошибка прогноза на холодном старте. */
  readonly defaultKappa2: number;
  /** Скорость обучения κ² (EMA). */
  readonly kappa2Alpha: number;
  /** Ограничение σ логнормали: у самых ворот (σ₀/T)² иначе раздувает окно до часов. */
  readonly maxSigma: number;
  /** Минимальное время в пути для логнормальной модели, с. */
  readonly minTravelS: number;
  /** Монотонный поиск проекции: сегментов назад и вперёд от прошлого. */
  readonly searchBackSegments: number;
  readonly searchAheadSegments: number;
  /** Боковое смещение, после которого пинг считается «вне маршрута», м. */
  readonly offRouteLateralM: number;
  /** Сколько пингов подряд вне маршрута до перехода на запасной расчёт. */
  readonly offRoutePings: number;
  /** Коэффициент извилистости дороги для расстояния по прямой. */
  readonly detourFactor: number;
  /** «Стоит»: смещение меньше радиуса за окно времени. */
  readonly stationaryRadiusM: number;
  readonly stationaryWindowMs: number;
  /** Шум GPS — меньшие смещения не считаем движением, м. */
  readonly gpsNoiseM: number;
  /** Скорость по датчику телефона, выше которой машина точно едет, км/ч. */
  readonly movingSpeedKmh: number;
  /** Подозрение на поломку: стоит дольше, мс. */
  readonly suspectedBreakdownMs: number;
  /** …и при этом стоит прямо на трассе (смещение от маршрута меньше), м. */
  readonly breakdownMaxLateralM: number;
  /** Радиус геозоны точки интереса (АЗС, кафе, стоянка), м. */
  readonly poiRadiusM: number;
  /** Ночной отдых: местные часы [start, end) и минимальная длительность стоянки. */
  readonly nightRestStartHour: number;
  readonly nightRestEndHour: number;
  readonly nightRestMinMs: number;
  /** Молчание GPS, после которого считаем «по счислению», мс. */
  readonly gpsSilenceMs: number;
  /** Во время молчания неопределённость растёт во столько раз быстрее. */
  readonly silenceSigmaFactor: number;
  /** P(опоздания) выше — «есть риск» (жёлтый). */
  readonly atRiskP: number;
  /** P(опоздания) выше на N оценках подряд — «опаздывает», запускаем перепланирование. */
  readonly lateP: number;
  readonly lateStreakToConfirm: number;
  /** Контрольные точки (км до завода) для обучения поправки водителя. */
  readonly checkpointsKm: readonly number[];
  readonly biasAlpha: number;
  /** Сжатие поправки к нулю: b·n/(n + shrinkN). */
  readonly biasShrinkN: number;
  /** Предел поправки водителя (±25 %). */
  readonly biasClamp: number;
  /** Отсечение выбросов одной поездки перед обучением поправки. */
  readonly biasRhoClamp: number;
  /** Скорость обучения профиля скорости маршрута по часам. */
  readonly profileAlpha: number;
  /** Без истории и маршрута: прямая × detour / эта скорость, км/ч; σ = fallbackSigma. */
  readonly fallbackSpeedKmh: number;
  readonly fallbackSigma: number;
  /** Сколько прошлых рейсов нужно, чтобы доверять истории по часу выезда. */
  readonly minHistoryTrips: number;
  /** Неопределённость прибытия «по расписанию» (никаких данных о машине), мин. */
  readonly scheduleSigmaMin: number;
  /** Радиус геозоны завода: ближе — «прибыл», м. */
  readonly arrivalRadiusM: number;
}

/** Окна записи и рекомендация (research 2.1–2.3). */
export interface SlotParams {
  /** Целевая загрузка весовых ρ. */
  readonly rho: number;
  /** Взвешиваний на машину (въезд + выезд). */
  readonly weighingsPerTruck: number;
  /** Неиспользованный резерв под машины без записи открывается для записи за это время до окна. */
  readonly reserveReleaseMs: number;
  /** Без данных о дороге: самое раннее окно — не раньше чем через столько минут. */
  readonly minLeadMin: number;
  /** Квантиль времени в пути для «успею к окну» и «когда выезжать». */
  readonly feasibleQuantile: number;
  /** Веса функции оценки: W + 0.5·|Δt| + 20·u² − 15·U·[раннее]. */
  readonly waitWeight: number;
  readonly distanceWeight: number;
  readonly loadWeight: number;
  readonly urgencyWeight: number;
  /** «Раннее» окно для бонуса срочности: не дальше стольких минут от самого раннего возможного. */
  readonly urgentWindowMin: number;
  /** Срочность сырья, начиная с которой показываем вариант «Нужен заводу». */
  readonly materialUrgentU: number;
  /** «Без очереди»: прогноз ожидания не больше, мин. */
  readonly noQueueMaxWaitMin: number;
  readonly lowLoad: number;
  readonly highLoad: number;
  /** Подсказка «подходит к вашему времени прибытия»: окно не дальше, мин. */
  readonly fitsEtaWindowMin: number;
  /** Записанные машины приезжают равномерно в [начало − before, начало + after], мин. */
  readonly arrivalSpreadBeforeMin: number;
  readonly arrivalSpreadAfterMin: number;
  /** Вероятность явки по умолчанию (априори Beta(8, 2) → 0.8; с напоминаниями выше). */
  readonly defaultPShow: number;
  /** Сколько минут моделируем очередь после последнего окна. */
  readonly simulationTailMin: number;
  /** «Выезжайте в …» округляем вниз до, мин. */
  readonly leaveAtRoundMin: number;
  readonly maxRecommendations: number;
}

/** Справедливость и перепланирование (research 2.4–2.5). */
export interface FairnessParams {
  /** Предупредил не меньше чем за столько минут до окна — честный (F2). */
  readonly earlyReportMin: number;
  /** Ждёт дольше — обслуживается в ближайшее окно независимо от π (F4). */
  readonly agingMin: number;
  /** Сколько ждём ответа водителя на предложение «заехать раньше», мин. */
  readonly offerResponseMin: number;
  /** Не предлагать водителю «раньше» чаще, чем раз в столько минут. */
  readonly offerCooldownMin: number;
  /** После переноса «позже» машине в пути столько минут не предлагаем «раньше». */
  readonly earlierAfterMoveMin: number;
  /** Приоритет после поломки держится, мс. */
  readonly breakdownPriorityMs: number;
  /** Новое окно опаздывающему: начало не раньше P80(прибытия) − этот запас, мин. */
  readonly moveLaterMarginMin: number;
  /** π = wait·1.0 + 30·U + 20·early_report − 10·late_silent. */
  readonly piWait: number;
  readonly piUrgency: number;
  readonly piEarlyReport: number;
  readonly piLateSilent: number;
  /** Свободные места заполняем в окнах, которые начинаются не позже чем через, мин. */
  readonly fillLookaheadMin: number;
  /** Целевая длина очереди на одну весовую (на платформе + ожидающий). */
  readonly callTargetPerBridge: number;
  /** После стольких истёкших вызовов машину вызывает только диспетчер. */
  readonly maxCallAttempts: number;
  /** Неявка: нет сигнала от машины дольше, мин. */
  readonly noShowSilenceMin: number;
  /** Срочность сырья, с которой приоритет поднимается и вызов объясняется дефицитом. */
  readonly urgentU: number;
}

/** Вес (research 3.1–3.4). */
export interface WeightParams {
  /** Цена деления весов d, кг. */
  readonly divisionKg: number;
  /** Окно стабилизации, мс (30 отсчётов при 10 Гц). */
  readonly stableWindowMs: number;
  /** Устойчивость должна держаться не меньше, мс. */
  readonly stableHoldMs: number;
  /** Минимум отсчётов в окне. */
  readonly minWindowSamples: number;
  /** Окно должно покрывать не меньше этой доли своей длительности. */
  readonly minWindowCoverage: number;
  /** На платформе что-то есть: среднее больше, кг. */
  readonly minLoadKg: number;
  /** Пустая платформа «в нуле», если показание в пределах ±, кг (одно деление). */
  readonly zeroToleranceKg: number;
  /** Предел стандартного отклонения и размаха — в делениях d. */
  readonly maxStdDivisions: number;
  readonly maxRangeDivisions: number;
  /** Два устойчивых показания разошлись больше чем на N·d — перевзвесить. */
  readonly reweighDivisions: number;
  /** Нет устойчивого веса дольше — передаём оператору, мс. */
  readonly stableTimeoutMs: number;
  /**
   * Машина стоит на платформе с перекрытым ИК-лучом (колесо на краю) дольше — тревога весовщику
   * и подсказка водителю, мс физического времени весов. Обычный заезд перекрывает луч на ~1–2 с.
   */
  readonly beamAlertMs: number;
  /** Вердикт: |Δ| ≤ tol — ok, ≤ criticalMultiplier·tol — warning, больше — critical. */
  readonly criticalMultiplier: number;
  /** Аномалия тары: последние N тар машины, минимум истории, порог z, минимальное отличие. */
  readonly tareHistorySize: number;
  readonly tareMinHistory: number;
  readonly tareZ: number;
  readonly tareMinDiffKg: number;
  readonly tareMinDiffPct: number;
}

/** CUSUM по поставщику (research 3.5). */
export interface CusumParams {
  /** k — половина сдвига, который ловим, в σ. */
  readonly k: number;
  /** h — порог тревоги в σ. */
  readonly h: number;
  /** Винсоризация z: крупные выбросы уже ловит допуск. */
  readonly zClamp: number;
  /** σ по умолчанию (0.5 %) и нижняя граница робастной оценки. */
  readonly defaultSigma: number;
  readonly minSigma: number;
  /** Сколько наблюдений нужно, чтобы доверять робастной σ. */
  readonly minSamplesForSigma: number;
}

/** Прогноз склада (research 4). */
export interface StockParams {
  readonly horizonH: number;
  readonly stepMin: number;
  /** z для P10/P90. */
  readonly z: number;
  /** U = clamp((zeroH − τ)/(zeroH − fullH), 0, 1). */
  readonly urgencyZeroH: number;
  readonly urgencyFullH: number;
  /** Силос продукции заполнен больше — вывоз срочный. */
  readonly siloFullPct: number;
  readonly siloUrgencyFloor: number;
  /** Неопределённость прибытия записанной машины вокруг середины окна, мин. */
  readonly bookedSigmaMin: number;
  /** Пороги статуса по срочности. */
  readonly riskU: number;
  readonly criticalU: number;
}

/** Решение по госномеру на КПП (research 5.1). */
export interface PlateParams {
  readonly autoOpenConfidence: number;
  readonly confirmConfidence: number;
  readonly confirmMaxDistance: number;
  /** Однозначность: второй кандидат дальше лучшего хотя бы на столько. */
  readonly ambiguityGap: number;
  /** Цена замены «похожих» символов (O/0, B/8…). */
  readonly confusableCost: number;
  /** Голосование по кадрам: нужно совпадений из 5. */
  readonly minVotes: number;
  /** Ожидаемые машины: окно записи в [now − before, now + after]. */
  readonly expectedBeforeMs: number;
  readonly expectedAfterMs: number;
}

/** Показатели (research 6). */
export interface KpiParams {
  /** «По записи»: заезд в [начало − tol, конец + tol], мин. */
  readonly bySlotToleranceMin: number;
}

export interface DomainParams {
  readonly eta: EtaParams;
  readonly slots: SlotParams;
  readonly fairness: FairnessParams;
  readonly weight: WeightParams;
  readonly cusum: CusumParams;
  readonly stock: StockParams;
  readonly plates: PlateParams;
  readonly kpi: KpiParams;
}

export const DEFAULT_PARAMS: DomainParams = {
  eta: {
    priorSpeedKmh: 50,
    minSpeedMs: 3,
    maxSpeedMs: 35,
    speedEmaTauS: 300,
    minPingIntervalS: 20,
    minProgressSpeedMs: 2,
    chunkM: 2000,
    nearTermDecayM: 15_000,
    trafficRangeM: 30_000,
    trafficMin: 0.8,
    trafficMax: 2.0,
    trafficTtlMs: 10 * MINUTE,
    defaultStopRateMinPerKm: 0.1,
    medianStopMin: 15,
    sigma0Min: 3,
    defaultKappa2: 0.0144,
    kappa2Alpha: 0.05,
    maxSigma: 0.8,
    minTravelS: 60,
    searchBackSegments: 5,
    searchAheadSegments: 40,
    offRouteLateralM: 300,
    offRoutePings: 3,
    detourFactor: 1.3,
    stationaryRadiusM: 50,
    stationaryWindowMs: 3 * MINUTE,
    gpsNoiseM: 15,
    movingSpeedKmh: 5,
    suspectedBreakdownMs: 20 * MINUTE,
    breakdownMaxLateralM: 50,
    poiRadiusM: 250,
    nightRestStartHour: 22,
    nightRestEndHour: 6,
    nightRestMinMs: 60 * MINUTE,
    gpsSilenceMs: 10 * MINUTE,
    silenceSigmaFactor: 2,
    atRiskP: 0.5,
    lateP: 0.8,
    lateStreakToConfirm: 2,
    checkpointsKm: [100, 50, 20, 5],
    biasAlpha: 0.2,
    biasShrinkN: 5,
    biasClamp: 0.25,
    biasRhoClamp: 1,
    profileAlpha: 0.1,
    fallbackSpeedKmh: 50,
    fallbackSigma: 0.25,
    minHistoryTrips: 3,
    scheduleSigmaMin: 20,
    arrivalRadiusM: 1500,
  },
  slots: {
    rho: 0.85,
    weighingsPerTruck: 2,
    reserveReleaseMs: 2 * HOUR,
    minLeadMin: 15,
    feasibleQuantile: 0.8,
    waitWeight: 1.0,
    distanceWeight: 0.5,
    loadWeight: 20,
    urgencyWeight: 15,
    urgentWindowMin: 120,
    materialUrgentU: 0.3,
    noQueueMaxWaitMin: 10,
    lowLoad: 0.5,
    highLoad: 0.8,
    fitsEtaWindowMin: 60,
    arrivalSpreadBeforeMin: 15,
    arrivalSpreadAfterMin: 15,
    defaultPShow: 0.9,
    simulationTailMin: 120,
    leaveAtRoundMin: 5,
    maxRecommendations: 3,
  },
  fairness: {
    earlyReportMin: 60,
    agingMin: 120,
    offerResponseMin: 5,
    offerCooldownMin: 30,
    earlierAfterMoveMin: 30,
    breakdownPriorityMs: DAY,
    moveLaterMarginMin: 15,
    piWait: 1.0,
    piUrgency: 30,
    piEarlyReport: 20,
    piLateSilent: -10,
    fillLookaheadMin: 60,
    callTargetPerBridge: 2,
    maxCallAttempts: 2,
    noShowSilenceMin: 30,
    urgentU: 0.7,
  },
  weight: {
    divisionKg: 20,
    stableWindowMs: 3000,
    stableHoldMs: 2000,
    minWindowSamples: 10,
    minWindowCoverage: 0.8,
    minLoadKg: 1000,
    zeroToleranceKg: 20,
    maxStdDivisions: 1,
    maxRangeDivisions: 2,
    reweighDivisions: 2,
    stableTimeoutMs: 60_000,
    beamAlertMs: 20_000,
    criticalMultiplier: 2,
    tareHistorySize: 10,
    tareMinHistory: 3,
    tareZ: 3.5,
    tareMinDiffKg: 150,
    tareMinDiffPct: 0.01,
  },
  cusum: {
    k: 0.5,
    h: 5,
    zClamp: 4,
    defaultSigma: 0.005,
    minSigma: 0.002,
    minSamplesForSigma: 20,
  },
  stock: {
    horizonH: 24,
    stepMin: 15,
    z: 1.2816,
    urgencyZeroH: 48,
    urgencyFullH: 8,
    siloFullPct: 0.9,
    siloUrgencyFloor: 0.7,
    bookedSigmaMin: 20,
    riskU: 0.35,
    criticalU: 0.7,
  },
  plates: {
    autoOpenConfidence: 0.85,
    confirmConfidence: 0.7,
    confirmMaxDistance: 1.0,
    ambiguityGap: 1.5,
    confusableCost: 0.3,
    minVotes: 3,
    expectedBeforeMs: 2 * HOUR,
    expectedAfterMs: 3 * HOUR,
  },
  kpi: {
    bySlotToleranceMin: 15,
  },
};
