/**
 * Демо-неисправности оборудования для жюри: колесо на краю весов, обрыв связи с весовым терминалом,
 * препятствие под стрелой КПП. Каждая разыгрывается на настоящем (симулируемом) железе — сервисы
 * узнают о ней только по датчикам, как на заводе, — и проходит сама, чтобы демо шло дальше.
 *
 * Длительность — в РЕАЛЬНОМ времени: смотреть можно на любой скорости демо (на ×60 сорок пять
 * секунд — это 45 минут модели). Реальное время считается по шагам движка: виртуальный шаг,
 * делённый на ускорение часов; на паузе неисправность тоже «стоит».
 */
import { isFinalStatus } from '@tz/shared';
import { GATE_ID } from '../db/seed/world';
import type { SimContext } from './context';
import type { SimHardware } from './hardware';

/** Сколько реального времени длится каждая неисправность, мс. */
export const FAULT_REAL_MS = {
  /** Колесо на краю платформы: дольше порога тревоги весовой (~20 с физики) на любой скорости. */
  axleOff: 45_000,
  scaleLink: 45_000,
  gateObstacle: 30_000,
} as const;
/**
 * Препятствие появляется только под поднятой стрелой — когда её поднимают (или она уже открыта)
 * для очередной машины: тогда видно, что стрела не опускается. Под закрытой стрелой «стрела не
 * опустится» рядом с «Шлагбаум: закрыт» — противоречие на экране КПП, поэтому ждём подъёма, но не
 * дольше этого: машин к КПП так и не было — сценарий снимается сам (запись в журнале).
 */
export const OBSTACLE_WAIT_REAL_MS = 3 * 60_000;
/**
 * «Колесо на краю», взведённое без машины (на территории никого), ждёт заезда машины симулятора не
 * дольше этого и снимается само: иначе оно висело бы часами и досталось бы случайной машине позже.
 */
export const AXLE_WAIT_REAL_MS = 3 * 60_000;

interface AxleFault {
  /** Машина, которой «достанется» колесо на краю; null — первая машина симулятора, что заедет на весы. */
  readonly visitId: string | null;
  /** Весы, на которых она стоит с колесом на краю; null — ещё не заехала. */
  scaleId: string | null;
  leftMs: number;
  /** Сколько реального времени ещё ждать заезда (только для visitId = null). */
  waitLeftMs: number;
}

interface ObstacleFault {
  /** Препятствие уже под стрелой (иначе ждёт, пока стрела пойдёт вверх). */
  active: boolean;
  /** Сколько реального времени ещё ждать подъёма стрелы, прежде чем снять сценарий. */
  waitLeftMs: number;
  /** Сколько реального времени препятствие ещё пролежит под стрелой (отсчёт — с появления). */
  leftMs: number;
}

export interface AxleTarget {
  readonly visitId: string | null;
  /** Машина уже стоит на этих весах, а вес не записан — колесо на краю у неё сразу. */
  readonly scaleId: string | null;
}

export class DemoFaults {
  private axle: AxleFault | null = null;
  /** Весы без связи → сколько реального времени осталось до восстановления. */
  private readonly links = new Map<string, number>();
  private obstacle: ObstacleFault | null = null;
  private lastAt: number | null = null;

  /** Колесо на краю у машины (или у первой, что заедет на весы); прежний такой случай заканчивается. */
  armAxleOff(target: AxleTarget, hardware: SimHardware): void {
    this.endAxle(hardware);
    this.axle = { visitId: target.visitId, scaleId: null, leftMs: FAULT_REAL_MS.axleOff, waitLeftMs: AXLE_WAIT_REAL_MS };
    if (target.scaleId !== null) this.applyAxle(this.axle, target.scaleId, hardware);
  }

  /**
   * Машина заезжает на весы: если «колесо на краю» взведено для неё — до того, как встанет нагрузка.
   * Взведено «на первую машину» — достаётся только машине симулятора: рейс жюри сценарии не трогают.
   */
  beforeMount(scaleId: string, visitId: string, hardware: SimHardware, simulated = true): void {
    const axle = this.axle;
    if (axle === null || axle.scaleId !== null) return;
    if (axle.visitId !== null && axle.visitId !== visitId) return;
    if (axle.visitId === null && !simulated) return;
    this.applyAxle(axle, scaleId, hardware);
  }

  /** Обрыв связи весового терминала; повторный — продлевает. false — весы не симулируются. */
  loseLink(scaleId: string, hardware: SimHardware): boolean {
    const platform = hardware.platform(scaleId);
    if (platform === null) return false;
    platform.setLinkLost(true);
    this.links.set(scaleId, FAULT_REAL_MS.scaleLink);
    return true;
  }

  /**
   * Что-то под стрелой КПП: как только стрелу поднимут для машины — ИК-луч перекрыт на 30 с.
   * Под закрытой стрелой не появляется никогда; подъёма нет 3 мин — сценарий снимается сам.
   */
  armObstacle(): void {
    if (this.obstacle?.active) {
      this.obstacle.leftMs = FAULT_REAL_MS.gateObstacle;
      return;
    }
    // Появится на ближайшем шаге движка: там известно, для какой машины поднята стрела.
    this.obstacle = { active: false, waitLeftMs: OBSTACLE_WAIT_REAL_MS, leftMs: FAULT_REAL_MS.gateObstacle };
  }

  /** Шаг до момента now (виртуальное время): отсчитать реальное время и снять истёкшие неисправности. */
  step(now: number, ctx: SimContext): void {
    const scale = ctx.services.ctx.timeScale();
    const realMs = this.lastAt === null || now <= this.lastAt || !(scale > 0) ? 0 : (now - this.lastAt) / scale;
    this.lastAt = now;
    this.stepAxle(realMs, ctx);
    this.stepLinks(realMs, ctx.hardware);
    this.stepObstacle(realMs, ctx);
  }

  /** Снять всё (новый день, остановка движка). */
  clear(hardware: SimHardware): void {
    this.endAxle(hardware);
    for (const scaleId of [...this.links.keys()]) this.restoreLink(scaleId, hardware);
    this.endObstacle(hardware);
  }

  // ───────────────────────────── Колесо на краю ─────────────────────────────

  private applyAxle(axle: AxleFault, scaleId: string, hardware: SimHardware): void {
    const platform = hardware.platform(scaleId);
    if (platform === null) return;
    axle.scaleId = scaleId;
    // Задние колёса не доехали до платформы — перекрыт луч въезда.
    platform.setAxleOff('entry');
  }

  private stepAxle(realMs: number, ctx: SimContext): void {
    const axle = this.axle;
    if (axle === null) return;
    if (axle.scaleId === null) {
      if (axle.visitId !== null) {
        // Машина, для которой взвели, уехала или рейс закрыт — взводить не для кого.
        const visit = ctx.services.visits.find(axle.visitId);
        if (visit === null || isFinalStatus(visit.status)) this.axle = null;
        return;
      }
      axle.waitLeftMs -= realMs;
      if (axle.waitLeftMs > 0) return;
      this.axle = null;
      ctx.log.info({ waitedRealMs: AXLE_WAIT_REAL_MS }, 'demo axle-off cancelled: no simulated truck mounted a scale');
      return;
    }
    axle.leftMs -= realMs;
    if (axle.leftMs <= 0) this.endAxle(ctx.hardware);
  }

  /** Водитель проехал вперёд: луч свободен, на платформу встала полная масса. */
  private endAxle(hardware: SimHardware): void {
    const axle = this.axle;
    this.axle = null;
    if (axle?.scaleId) hardware.platform(axle.scaleId)?.setAxleOff(null);
  }

  // ───────────────────────────── Связь с весами ─────────────────────────────

  private stepLinks(realMs: number, hardware: SimHardware): void {
    for (const [scaleId, left] of [...this.links]) {
      if (left - realMs > 0) this.links.set(scaleId, left - realMs);
      else this.restoreLink(scaleId, hardware);
    }
  }

  private restoreLink(scaleId: string, hardware: SimHardware): void {
    this.links.delete(scaleId);
    hardware.platform(scaleId)?.setLinkLost(false);
  }

  // ───────────────────────────── Препятствие под стрелой ─────────────────────────────

  private stepObstacle(realMs: number, ctx: SimContext): void {
    const obstacle = this.obstacle;
    if (obstacle === null) return;
    if (!obstacle.active) {
      // Сначала — не подняли ли стрелу: подъём в последний миг ожидания тоже годится.
      if (this.startObstacleIfBoomUp(obstacle, ctx)) return;
      obstacle.waitLeftMs -= realMs;
      if (obstacle.waitLeftMs > 0) return;
      // Стрелу так и не подняли — под закрытой препятствие не кладём, сценарий снимается.
      this.obstacle = null;
      ctx.log.info(
        { waitedRealMs: OBSTACLE_WAIT_REAL_MS },
        'demo gate obstacle cancelled: the boom was never raised for a truck',
      );
      return;
    }
    obstacle.leftMs -= realMs;
    if (obstacle.leftMs <= 0) this.endObstacle(ctx.hardware);
  }

  /**
   * Стрелу поднимают или она открыта (машину пропускают) — препятствие под ней. true — появилось.
   * Стрелу подняли для машины жюри — не трогаем её рейс, ждём следующую машину.
   */
  private startObstacleIfBoomUp(obstacle: ObstacleFault, ctx: SimContext): boolean {
    const boom = ctx.hardware.barrierState();
    // «Закрывается» не годится: машина уже проехала, а стрела ещё секунду назад шла вниз.
    if (boom !== 'opening' && boom !== 'open') return false;
    const passing = ctx.services.gate.state(GATE_ID).currentVisitId;
    if (passing !== null && ctx.services.visits.find(passing)?.simulated === false) return false;
    obstacle.active = true;
    ctx.hardware.setGateObstacle(true);
    return true;
  }

  private endObstacle(hardware: SimHardware): void {
    const active = this.obstacle?.active ?? false;
    this.obstacle = null;
    if (active) hardware.setGateObstacle(false);
  }
}
