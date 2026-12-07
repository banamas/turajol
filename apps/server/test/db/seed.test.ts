import { beforeAll, describe, expect, it } from 'vitest';
import { asc } from 'drizzle-orm';
import { DAY, HOUR, isKzPhone, isValidPlate, MINUTE, normalizePhone, plateRegion } from '@tz/shared';
import { verifyPin } from '../../src/db/pin';
import { waybillsRepo } from '../../src/db/repos';
import {
  alerts,
  drivers,
  materials,
  routes,
  staffUsers,
  stockMovements,
  supplierStats,
  suppliers,
  vehicles,
  visits,
  waybills,
} from '../../src/db/schema';
import { getSeedMeta, seedDatabase } from '../../src/db/seed';
import { isValidBin } from '../../src/db/seed/bin';
import { buildFleet, DEMO_DRIVER_PHONE, VEHICLE_SPECS } from '../../src/db/seed/fleet';
import { BIASED_SUPPLIER_ID, CUSUM, generateHistory, HISTORY_DAYS } from '../../src/db/seed/history';
import { accessRoad, ROUTES_FILE, routeFixture } from '../../src/db/seed/geo/roads';
import { haversineKm, polylineLengthKm, TRUCK_MAX_SPEED_KMH } from '../../src/db/seed/routes';
import { demoSite } from '../../src/db/seed/site/layout';
import { DEMO_PLANT_NAME, MATERIALS, SUPPLIERS } from '../../src/db/seed/world';
import { DEFAULT_SETTINGS, getSettings } from '../../src/db/settings';
import type { VisitRow } from '../../src/db/types';
import { countRows, NOW, seededDb, UTC_OFFSET_MIN, type SeededDb } from './helpers';

let h: SeededDb;
let allVisits: VisitRow[];

/** Сколько строк сид записал во все таблицы приложения (без служебных таблиц SQLite и миграций). */
function totalRows(db: SeededDb): number {
  const tables = db.sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%'")
    .all() as { name: string }[];
  return tables.reduce((sum, t) => sum + countRows(db, t.name), 0);
}

beforeAll(() => {
  h = seededDb();
  allVisits = h.db.select().from(visits).orderBy(asc(visits.seq)).all();
});

describe('seedDatabase: справочники', () => {
  it('создаёт демо-мир ARCHITECTURE §6', () => {
    expect(countRows(h, 'points')).toBe(12);
    expect(countRows(h, 'materials')).toBe(7);
    expect(countRows(h, 'suppliers')).toBe(8);
    expect(countRows(h, 'routes')).toBe(8);
    expect(countRows(h, 'staff_users')).toBe(5);
    expect(countRows(h, 'drivers')).toBe(71);
    expect(countRows(h, 'vehicles')).toBe(71);
    expect(countRows(h, 'supplier_stats')).toBe(5);
  });

  it('быстрый: объём работы в бюджете, время — без катастроф', () => {
    // Сид идёт при каждом старте и сбросе демо — должен быть быстрым. Время сида определяется числом
    // записанных строк (история дней + сегодняшний план, ≈ 24 тыс.; сид детерминирован) — его и держим
    // в бюджете точно: рост объёма на четверть уже повод разобраться.
    expect(totalRows(h)).toBeLessThan(30_000);
    // Часы и CPU процесса в полном прогоне нестабильны: один сид ≈ 0,9 с по часам (CPU 1,1–1,6 с — с
    // потоками GC и компилятора V8), а под 16 параллельными воркерами — 3,1–3,3 с по часам и > 3 с CPU
    // при той же работе. Поэтому по времени ловим только катастрофу (например, вставки без транзакции):
    // 8 с — с запасом ×2,5 к худшему замеру под нагрузкой.
    expect(h.seedMs).toBeLessThan(8000);
  });

  it('идемпотентен: повторный вызов ничего не меняет', () => {
    const before = countRows(h, 'visits');
    const again = seedDatabase(h.db, { now: NOW + DAY, utcOffsetMin: UTC_OFFSET_MIN });
    expect(again.seeded).toBe(false);
    expect(again.meta).toEqual(h.seed.meta);
    expect(countRows(h, 'visits')).toBe(before);
  });

  it('детерминирован: тот же now — те же данные', () => {
    const other = seededDb();
    const otherVisits = other.db.select().from(visits).orderBy(asc(visits.seq)).all();
    expect(otherVisits).toEqual(allVisits);
    other.sqlite.close();
  });

  it('хранит настройки по умолчанию с поясом завода', () => {
    expect(getSettings(h.db)).toEqual({ ...DEFAULT_SETTINGS, plantName: DEMO_PLANT_NAME, utcOffsetMin: UTC_OFFSET_MIN });
    expect(getSettings(h.db).plantName.ru).not.toContain('демо');
    expect(getSeedMeta(h.db)).toEqual(h.seed.meta);
  });

  it('остатки материалов — табличные', () => {
    const rows = h.db.select().from(materials).all();
    for (const m of MATERIALS) expect(rows.find((r) => r.id === m.id)?.stockT).toBe(m.stockT);
  });

  it('БИН контрагентов проходят проверку контрольной цифры', () => {
    for (const s of h.db.select().from(suppliers).all()) expect(isValidBin(s.bin)).toBe(true);
  });

  it('PIN персонала проверяются по хешу с солью', () => {
    const staff = h.db.select().from(staffUsers).all();
    const pins: Record<string, string> = {
      dispatcher: '1111',
      gate: '2222',
      scale: '3333',
      manager: '4444',
      admin: '0000',
    };
    for (const u of staff) {
      expect(verifyPin(pins[u.role]!, u.id, u.pinHash)).toBe(true);
      expect(verifyPin('9999', u.id, u.pinHash)).toBe(false);
    }
    expect(new Set(staff.map((u) => u.pinHash)).size).toBe(staff.length);
  });
});

describe('seedDatabase: маршруты по настоящим дорогам', () => {
  const site = demoSite();
  const gate: [number, number] = [site.gate[1], site.gate[0]];

  it('каждый маршрут начинается в месте погрузки из файла и заканчивается ровно в воротах площадки', () => {
    const rows = h.db.select().from(routes).all();
    for (const s of SUPPLIERS) {
      const route = rows.find((r) => r.id === `route_${s.id}`)!;
      const fixture = routeFixture(s.id);
      expect(route.polyline[0]).toEqual(fixture.polyline[0]);
      expect(route.polyline.at(-1)).toEqual(gate);
      expect(route.polyline.length).toBeGreaterThan(fixture.polyline.length);
    }
  });

  it('длина: по дорогам — как в файле маршрутов (±2 %), полилиния не длиннее дороги и короче не более чем на 5 %', () => {
    const accessKm = polylineLengthKm(accessRoad(site));
    expect(accessKm).toBeGreaterThan(0.4);
    expect(accessKm).toBeLessThan(1);
    for (const route of h.db.select().from(routes).all()) {
      const fixture = ROUTES_FILE.routes.find((f) => `route_${f.supplierId}` === route.id)!;
      const roadKm = fixture.lengthKm + accessKm;
      expect(Math.abs(route.lengthKm - roadKm) / roadKm).toBeLessThan(0.02);
      const measured = polylineLengthKm(route.polyline);
      expect(measured).toBeLessThanOrEqual(route.lengthKm + 0.05);
      expect((route.lengthKm - measured) / route.lengthKm).toBeLessThan(0.05);
    }
  });

  it('расстояние и время контрагентов — из файла маршрутов (единый источник)', () => {
    const rows = h.db.select().from(routes).all();
    const supplierRows = h.db.select().from(suppliers).all();
    for (const s of SUPPLIERS) {
      const fixture = routeFixture(s.id);
      const route = rows.find((r) => r.id === `route_${s.id}`)!;
      expect(route.typicalMinutes).toBe(s.typicalMinutes);
      expect(route.lengthKm).toBe(s.distanceKm);
      expect(supplierRows.find((r) => r.id === s.id)?.distanceKm).toBe(s.distanceKm);
      // До ворот на 0,6 км и ~1 мин дальше, чем до съезда с трассы.
      expect(s.typicalMinutes - fixture.typicalMinutes).toBeGreaterThanOrEqual(1);
      expect(s.typicalMinutes - fixture.typicalMinutes).toBeLessThanOrEqual(2);
    }
    expect(SUPPLIERS.find((s) => s.id === 'sup_gypsum')!.typicalMinutes).toBeCloseTo(116, -1);
    expect(SUPPLIERS.find((s) => s.id === 'sup_iron')!.typicalMinutes).toBeCloseTo(268, -1);
  });

  it('полилиния непрерывна: отрезки не длиннее 15 км (прямые участки трассы в степи), без скачков', () => {
    for (const route of h.db.select().from(routes).all()) {
      for (let i = 1; i < route.polyline.length; i++) {
        expect(haversineKm(route.polyline[i - 1]!, route.polyline[i]!)).toBeLessThan(15);
      }
    }
  });

  it('профиль скорости: 24 часа, в час пик медленнее, чем днём, днём по профилю — типичное время', () => {
    for (const route of h.db.select().from(routes).all()) {
      expect(route.speedProfile).toHaveLength(24);
      expect(route.speedProfile[8]!).toBeLessThan(route.speedProfile[12]!);
      expect(route.speedProfile[18]!).toBeLessThan(route.speedProfile[12]!);
      for (const v of route.speedProfile) {
        expect(v).toBeGreaterThan(25);
        expect(v).toBeLessThanOrEqual(TRUCK_MAX_SPEED_KMH);
      }
      // Днём время по профилю + остановки ≈ типичное время — по той полилинии, по которой едут машины.
      const km = polylineLengthKm(route.polyline);
      const minutes = (km / route.speedProfile[12]!) * 60 + route.stopRateMinPerKm * km;
      expect(Math.abs(minutes - route.typicalMinutes)).toBeLessThan(1);
    }
  });
});

describe('seedDatabase: водители и машины', () => {
  it('все госномера валидны, в основном Карагандинская область', () => {
    const plates = h.db
      .select()
      .from(vehicles)
      .all()
      .map((v) => v.plate);
    for (const p of plates) expect(isValidPlate(p)).toBe(true);
    for (const v of allVisits) expect(isValidPlate(v.plate)).toBe(true);
    const region09 = plates.filter((p) => plateRegion(p) === '09').length;
    expect(region09 / plates.length).toBeGreaterThan(0.5);
  });

  it('у каждого водителя ровно одна машина, тара и грузоподъёмность по типу', () => {
    const vs = h.db.select().from(vehicles).all();
    const ds = h.db.select().from(drivers).all();
    for (const d of ds) expect(vs.filter((v) => v.driverId === d.id)).toHaveLength(1);
    for (const v of vs) {
      const spec = VEHICLE_SPECS[v.type as keyof typeof VEHICLE_SPECS];
      expect(v.tareKg).toBeGreaterThanOrEqual(spec.tareKg[0]);
      expect(v.tareKg).toBeLessThanOrEqual(spec.tareKg[1]);
      expect(v.maxPayloadKg).toBeGreaterThanOrEqual(spec.payloadKg[0]);
      expect(v.maxPayloadKg).toBeLessThanOrEqual(spec.payloadKg[1]);
      expect([40000, 44000]).toContain(v.maxGrossKg);
    }
  });

  it('телефоны уникальны, нормализованы и из вымышленного диапазона', () => {
    const ds = h.db.select().from(drivers).all();
    expect(new Set(ds.map((d) => d.phone)).size).toBe(ds.length);
    for (const d of ds) {
      expect(normalizePhone(d.phone)).toBe(d.phone);
      expect(isKzPhone(d.phone)).toBe(true);
      expect(d.phone.startsWith('+7700000')).toBe(true);
    }
  });

  it('языки ≈ 55% ru / 40% kk / 5% en', () => {
    const sim = h.db
      .select()
      .from(drivers)
      .all()
      .filter((d) => d.simulated);
    expect(sim).toHaveLength(70);
    const share = (lang: string) => sim.filter((d) => d.lang === lang).length / sim.length;
    expect(share('ru')).toBeGreaterThan(0.5);
    expect(share('ru')).toBeLessThan(0.6);
    expect(share('kk')).toBeGreaterThan(0.35);
    expect(share('kk')).toBeLessThan(0.45);
    expect(share('en')).toBeGreaterThan(0.02);
    expect(share('en')).toBeLessThan(0.08);
  });

  it('статистика водителей согласована с историей', () => {
    for (const d of h.db.select().from(drivers).all()) {
      const own = allVisits.filter((v) => v.driverId === d.id);
      expect(d.trips).toBe(own.filter((v) => v.status === 'completed').length);
      expect(d.noShows30d).toBe(own.filter((v) => v.status === 'no_show').length);
      expect(d.onTimeTrips).toBeLessThanOrEqual(d.trips);
      expect(d.streak).toBeLessThanOrEqual(d.trips);
      expect(d.rating).toBeGreaterThanOrEqual(1);
      expect(d.rating).toBeLessThanOrEqual(5);
    }
  });

  it('демо-водитель для живого показа: не симулируется, есть история и серия «вовремя»', () => {
    const demo = h.db
      .select()
      .from(drivers)
      .all()
      .find((d) => d.phone === DEMO_DRIVER_PHONE)!;
    expect(demo.simulated).toBe(false);
    expect(demo.trips).toBeGreaterThanOrEqual(8);
    expect(demo.streak).toBe(demo.trips);
  });
});

describe('seedDatabase: история пилота', () => {
  const served = () => allVisits.filter((v) => v.status === 'completed');

  it('14 дней до сегодняшнего утра, сегодняшних записей нет', () => {
    const { historyFrom, historyTo } = h.seed.meta;
    expect(historyTo - historyFrom).toBe(HISTORY_DAYS * DAY);
    expect(historyTo).toBeLessThanOrEqual(NOW);
    expect(NOW - historyTo).toBeLessThan(DAY);
    for (const v of allVisits) {
      expect(['completed', 'cancelled', 'no_show']).toContain(v.status);
      expect(v.updatedAt).toBeLessThan(historyTo);
      if (v.slotStart !== null) expect(v.slotStart).toBeGreaterThanOrEqual(historyFrom);
    }
    expect(allVisits.length).toBeGreaterThan(1200);
    expect(allVisits.length).toBeLessThan(1800);
  });

  it('моменты обслуженного визита идут по порядку', () => {
    for (const v of served()) {
      const chain = [
        v.bookedAt,
        v.departedAt,
        v.arrivedAt,
        v.calledAt,
        v.gateInAt,
        v.weigh1At,
        v.processingAt,
        v.weigh2At,
        v.gateOutAt,
      ].filter((t): t is number => t !== null);
      for (let i = 1; i < chain.length; i++) expect(chain[i]!).toBeGreaterThanOrEqual(chain[i - 1]!);
      expect(v.netKg).toBe(Math.abs(v.weigh1Kg! - v.weigh2Kg!));
    }
  });

  it('все моменты — целые миллисекунды (контракт Ms = int)', () => {
    const checks: [string, string[]][] = [
      [
        'visits',
        [
          'booked_at',
          'confirmed_at',
          'departed_at',
          'arrived_at',
          'called_at',
          'gate_in_at',
          'weigh1_at',
          'processing_at',
          'weigh2_at',
          'gate_out_at',
          'cancelled_at',
          'created_at',
          'updated_at',
        ],
      ],
      ['visit_events', ['at']],
      ['weighings', ['at']],
      ['plate_reads', ['at']],
      ['waybills', ['issued_at']],
      ['alerts', ['at', 'ack_at', 'resolved_at']],
      ['ai_decisions', ['at', 'resolved_at']],
      ['stock_movements', ['at']],
      ['drivers', ['created_at']],
    ];
    for (const [table, columns] of checks) {
      for (const column of columns) {
        const row = h.sqlite
          .prepare(
            `SELECT count(*) AS n FROM "${table}" WHERE "${column}" IS NOT NULL AND "${column}" != CAST("${column}" AS INTEGER)`,
          )
          .get() as { n: number };
        expect(row.n, `${table}.${column}`).toBe(0);
      }
    }
  });

  it('номера рейсов идут подряд с 1, коды пропусков уникальны', () => {
    expect(allVisits.map((v) => v.seq)).toEqual(allVisits.map((_, i) => i + 1));
    expect(new Set(allVisits.map((v) => v.passCode)).size).toBe(allVisits.length);
  });

  it('вердикты: почти всё в норме, немного предупреждений, единичные критические — с тревогами', () => {
    const list = served();
    const count = (verdict: string) => list.filter((v) => v.verdict === verdict).length;
    expect(count('ok') / list.length).toBeGreaterThan(0.97);
    expect(count('warning')).toBeGreaterThanOrEqual(5);
    expect(count('warning')).toBeLessThanOrEqual(20);
    expect(count('critical')).toBeGreaterThanOrEqual(1);
    expect(count('critical')).toBeLessThanOrEqual(3);
    const weightAlerts = h.db
      .select()
      .from(alerts)
      .all()
      .filter((a) => a.type === 'weight_discrepancy');
    expect(weightAlerts).toHaveLength(count('warning') + count('critical'));
    expect(weightAlerts.every((a) => a.status === 'resolved')).toBe(true);
    for (const v of list) {
      if (v.verdict === 'ok') expect(Math.abs(v.diffKg!)).toBeLessThanOrEqual(v.toleranceKg!);
    }
  });

  it('KPI улучшаются: ожидание ~60 → ~25 мин, по записи ~55% → ~82%', () => {
    const { historyFrom } = h.seed.meta;
    const dayKpi = (day: number) => {
      const from = historyFrom + day * DAY;
      const inDay = allVisits.filter(
        (v) => v.gateInAt !== null && v.gateInAt >= from && v.gateInAt < from + DAY,
      );
      const bySlot = inDay.filter(
        (v) =>
          v.slotStart !== null &&
          v.gateInAt! >= v.slotStart - 15 * MINUTE &&
          v.gateInAt! <= v.slotEnd! + 15 * MINUTE,
      );
      const waits = inDay.map((v) => (v.weigh1At! - v.arrivedAt!) / MINUTE);
      return { bySlot: bySlot.length / inDay.length, wait: waits.reduce((s, w) => s + w, 0) / waits.length };
    };
    const avg = (days: number[], key: 'bySlot' | 'wait') =>
      days.reduce((s, d) => s + dayKpi(d)[key], 0) / days.length;
    expect(avg([0, 1, 2], 'wait')).toBeGreaterThan(48);
    expect(avg([0, 1, 2], 'wait')).toBeLessThan(65);
    expect(avg([11, 12, 13], 'wait')).toBeGreaterThan(20);
    expect(avg([11, 12, 13], 'wait')).toBeLessThan(32);
    expect(avg([0, 1, 2], 'bySlot')).toBeGreaterThan(0.45);
    expect(avg([0, 1, 2], 'bySlot')).toBeLessThan(0.65);
    expect(avg([11, 12, 13], 'bySlot')).toBeGreaterThan(0.74);
    expect(avg([11, 12, 13], 'bySlot')).toBeLessThan(0.9);
  });

  it('по накладной на каждый обслуженный рейс, в основном бумажные; открытых нет', () => {
    const wbs = h.db.select().from(waybills).all();
    expect(wbs).toHaveLength(served().length);
    const ettn = wbs.filter((w) => w.kind === 'ettn').length;
    expect(ettn).toBeGreaterThan(0);
    expect(ettn / wbs.length).toBeLessThan(0.3);
    for (const v of served().slice(0, 50)) expect(waybillsRepo.findOpenByPlate(h.db, v.plate)).toBeNull();
  });

  it('склад: за сутки остаток почти не меняется (баланс прихода, расхода и ж/д)', () => {
    const moves = h.db.select().from(stockMovements).all();
    const { historyFrom } = h.seed.meta;
    for (const m of MATERIALS) {
      for (let day = 0; day < HISTORY_DAYS; day++) {
        const from = historyFrom + day * DAY;
        const net = moves
          .filter((x) => x.materialId === m.id && x.at >= from && x.at < from + DAY)
          .reduce((s, x) => s + x.deltaT, 0);
        expect(Math.abs(net)).toBeLessThanOrEqual(m.stockT * 0.011);
      }
    }
  });
});

describe('seedDatabase: CUSUM поставщиков', () => {
  it('«Северный» близок к порогу, но ниже — тревога сработает в демо-день', () => {
    const north = h.db
      .select()
      .from(supplierStats)
      .all()
      .find((s) => s.supplierId === BIASED_SUPPLIER_ID)!;
    expect(north.cusum).toBeGreaterThanOrEqual(2);
    expect(north.cusum).toBeLessThan(CUSUM.h - 1);
    expect(north.lastAlarmAt).toBeNull();
    expect(north.nSinceReset).toBeGreaterThan(0);
    expect(north.sumXSinceReset / north.nSinceReset).toBeGreaterThan(0.004);
  });

  it('у остальных поставщиков CUSUM спокоен, ложных тревог в истории нет', () => {
    for (const s of h.db.select().from(supplierStats).all()) {
      if (s.supplierId === BIASED_SUPPLIER_ID) continue;
      expect(s.cusum).toBeLessThan(1.5);
      expect(s.lastAlarmAt).toBeNull();
    }
    expect(
      h.db
        .select()
        .from(alerts)
        .all()
        .filter((a) => a.type === 'supplier_bias'),
    ).toHaveLength(0);
  });

  it('приписка «Северного» — внутри допуска: в истории это «норма»', () => {
    const north = allVisits.filter((v) => v.supplierId === BIASED_SUPPLIER_ID && v.status === 'completed');
    const lastFour = north.sort((a, b) => a.weigh2At! - b.weigh2At!).slice(-4);
    for (const v of lastFour) {
      expect(v.diffPct!).toBeGreaterThan(0.4);
      expect(v.diffPct!).toBeLessThan(0.8);
      expect(v.verdict).toBe('ok');
    }
  });
});

describe('generateHistory: инварианты не зависят от даты демо', () => {
  it('для недели разных дат: CUSUM «Северного» 2…4, без тревог и без «перетекания» в сегодня', () => {
    const fleet = buildFleet();
    for (let i = 0; i < 7; i++) {
      const now = NOW + i * DAY + (i % 3) * 5 * HOUR;
      const history = generateHistory({ now, utcOffsetMin: UTC_OFFSET_MIN, fleet });
      const north = history.supplierStats.find((s) => s.supplierId === BIASED_SUPPLIER_ID)!;
      expect(north.cusum).toBeGreaterThanOrEqual(2);
      expect(north.cusum).toBeLessThan(4);
      for (const s of history.supplierStats) expect(s.lastAlarmAt).toBeNull();
      const latest = Math.max(
        ...history.rows.visits.map((v) => v.updatedAt),
        ...history.rows.events.map((e) => e.at),
        ...history.rows.stockMovements.map((m) => m.at),
      );
      expect(latest).toBeLessThan(history.to);
    }
  });
});
