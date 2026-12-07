/**
 * Громкий сигнал вызова на КПП (Web Audio, без звуковых файлов — работает и без сети) и вибрация.
 *
 * Браузеры запрещают звук до первого касания страницы, поэтому контекст «разогревается»
 * при любом касании (unlockAudio) — водитель трогает экран при записи, и к моменту вызова звук разрешён.
 */

let context: AudioContext | null = null;

export function unlockAudio(): void {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return;
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
}

interface Note {
  frequencyHz: number;
  offsetS: number;
  durationS: number;
}

/** Восходящее «та-та-таа» дважды: различимо в шумной кабине и не похоже на звонок телефона. */
const CHIME: readonly Note[] = [0, 1.1].flatMap((start) => [
  { frequencyHz: 880, offsetS: start, durationS: 0.18 },
  { frequencyHz: 1175, offsetS: start + 0.22, durationS: 0.18 },
  { frequencyHz: 1568, offsetS: start + 0.44, durationS: 0.36 },
]);

const PEAK_GAIN = 0.35;
const ATTACK_S = 0.015;

function playNote(audio: AudioContext, note: Note, startAt: number): void {
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  // Прямоугольная волна громче синусоиды той же амплитуды — её слышно сквозь мотор.
  oscillator.type = 'square';
  oscillator.frequency.value = note.frequencyHz;
  const begin = startAt + note.offsetS;
  const end = begin + note.durationS;
  gain.gain.setValueAtTime(0, begin);
  gain.gain.linearRampToValueAtTime(PEAK_GAIN, begin + ATTACK_S);
  gain.gain.exponentialRampToValueAtTime(0.001, end);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(begin);
  oscillator.stop(end + 0.02);
}

/**
 * Сыграть сигнал вызова. Если браузер усыпил звук (вкладка была в фоне) — сначала будим его.
 * Не разбудился (не было касания страницы) — молчим: вибрация и голос всё равно сработают.
 */
export function playCallChime(): void {
  unlockAudio();
  const audio = context;
  if (!audio) return;
  const play = () => {
    const startAt = audio.currentTime + 0.05;
    for (const note of CHIME) playNote(audio, note, startAt);
  };
  if (audio.state === 'running') play();
  else audio.resume().then(play, () => undefined);
}

/** Длинная-короткая-длинная: вызов на КПП. */
export const CALL_VIBRATION: readonly number[] = [600, 200, 600, 200, 900];
/** Короткий двойной импульс: обычное важное уведомление. */
export const NOTICE_VIBRATION: readonly number[] = [200, 120, 200];

export function vibrate(pattern: readonly number[]): void {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate([...pattern]);
}
