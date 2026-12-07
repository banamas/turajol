/**
 * Голосование по кадрам (docs/research/algorithms.md §5.1): номер принимается, когда одна и та же строка
 * прочитана минимум в 3 из 5 последних кадров. Один кадр с бликом не откроет шлагбаум чужой машине.
 *
 * Принятый номер отправляется на сервер один раз: пока табличка остаётся перед камерой, повторы
 * не шлём. Номер снова можно принять, когда он пропал из кадра на целое окно голосования.
 */

export interface FrameReading {
  plate: string;
  /** Уверенность OCR этого кадра, 0..100. */
  confidence: number;
  /** Когда снят кадр (performance.now()), — чтобы мерить задержку «первый кадр → решение». */
  at: number;
}

export type VoteOutcome =
  | { kind: 'none' }
  | { kind: 'voting'; plate: string; votes: number }
  /**
   * Номер впервые набрал кворум — его нужно отправить. confidence — средняя по согласным кадрам, 0..100;
   * firstSeenAt — время первого из согласных кадров.
   */
  | { kind: 'accepted'; plate: string; votes: number; confidence: number; firstSeenAt: number }
  /** Номер уже отправлен и всё ещё в кадре. */
  | { kind: 'held'; plate: string; votes: number };

export interface PlateVoterOptions {
  windowSize: number;
  required: number;
}

export const DEFAULT_VOTER_OPTIONS: PlateVoterOptions = { windowSize: 5, required: 3 };

interface Leader {
  plate: string;
  votes: number;
  confidence: number;
  firstSeenAt: number;
}

export class PlateVoter {
  private readonly frames: Array<FrameReading | null> = [];
  private accepted: string | null = null;
  private absentStreak = 0;

  constructor(private readonly options: PlateVoterOptions = DEFAULT_VOTER_OPTIONS) {}

  /** Последние кадры (null — номер не прочитан), от старых к новым. */
  get history(): ReadonlyArray<FrameReading | null> {
    return this.frames;
  }

  push(frame: FrameReading | null): VoteOutcome {
    this.frames.push(frame);
    if (this.frames.length > this.options.windowSize) this.frames.shift();
    this.trackAccepted(frame);

    const leader = this.leader();
    if (!leader) return { kind: 'none' };
    if (leader.votes < this.options.required)
      return { kind: 'voting', plate: leader.plate, votes: leader.votes };
    if (leader.plate === this.accepted) return { kind: 'held', plate: leader.plate, votes: leader.votes };
    this.accepted = leader.plate;
    this.absentStreak = 0;
    return { kind: 'accepted', ...leader };
  }

  /** Забыть всё (сменили камеру, оператор нажал «Сбросить»). */
  reset(): void {
    this.frames.length = 0;
    this.accepted = null;
    this.absentStreak = 0;
  }

  private trackAccepted(frame: FrameReading | null): void {
    if (this.accepted === null) return;
    this.absentStreak = frame?.plate === this.accepted ? 0 : this.absentStreak + 1;
    if (this.absentStreak >= this.options.windowSize) this.accepted = null;
  }

  /** Самый частый номер в окне; при равенстве — тот, что встретился последним. */
  private leader(): Leader | null {
    const tally = new Map<
      string,
      { votes: number; confidenceSum: number; firstSeenAt: number; lastIndex: number }
    >();
    this.frames.forEach((frame, index) => {
      if (!frame) return;
      const entry = tally.get(frame.plate) ?? {
        votes: 0,
        confidenceSum: 0,
        firstSeenAt: frame.at,
        lastIndex: index,
      };
      entry.votes += 1;
      entry.confidenceSum += frame.confidence;
      entry.lastIndex = index;
      tally.set(frame.plate, entry);
    });
    let best: (Leader & { lastIndex: number }) | null = null;
    for (const [plate, entry] of tally) {
      const better =
        !best || entry.votes > best.votes || (entry.votes === best.votes && entry.lastIndex > best.lastIndex);
      if (better) {
        best = {
          plate,
          votes: entry.votes,
          confidence: entry.confidenceSum / entry.votes,
          firstSeenAt: entry.firstSeenAt,
          lastIndex: entry.lastIndex,
        };
      }
    }
    return (
      best && {
        plate: best.plate,
        votes: best.votes,
        confidence: best.confidence,
        firstSeenAt: best.firstSeenAt,
      }
    );
  }
}
