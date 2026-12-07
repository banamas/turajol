/**
 * Метки поверх карты рейса — обычные DOM-элементы (MapLibre Marker): их немного (завод, начало рейса,
 * цель на заводе), зато текст любой (шрифты карты не знают «≈» и казахских букв вне кириллицы),
 * а пульс — простая CSS-анимация без перерисовки карты. Оформление — trip.css.
 */

export type PinLook = 'plant' | 'origin';
/** pulse — своё машино-место (кольца расходятся), flag — следующая точка (флажок с подписью). */
export type TargetLook = 'pulse' | 'flag';

/** Значки лежат прямо в разметке: метка не ждёт загрузки картинок. */
const FACTORY_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21V10l5 3V10l5 3V6h4l1 15z" fill="currentColor"/></svg>';
const START_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor"/></svg>';

function labelSpan(text: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'drv-pin-label';
  span.textContent = text;
  return span;
}

/** Пин «Завод» / «Откуда»: кружок со значком и подпись рядом. */
export function createPinElement(look: PinLook, label: string): HTMLElement {
  const root = document.createElement('div');
  root.className = `drv-pin drv-pin-${look}`;
  root.setAttribute('aria-hidden', 'true');
  const icon = document.createElement('span');
  icon.className = 'drv-pin-icon';
  icon.innerHTML = look === 'plant' ? FACTORY_ICON : START_ICON;
  root.append(icon);
  if (label) root.append(labelSpan(label));
  return root;
}

/** Обновить подпись пина, не пересоздавая метку. */
export function setPinLabel(root: HTMLElement, label: string): void {
  const existing = root.querySelector<HTMLSpanElement>('.drv-pin-label');
  if (!label) {
    existing?.remove();
    return;
  }
  if (existing) existing.textContent = label;
  else root.append(labelSpan(label));
}

/**
 * Цель на заводе: пульсирующее место или флажок со стрелкой вниз. withDot — точка в центре пульса:
 * не нужна, когда на месте уже стоит своя машина (точка закрыла бы её).
 */
export function createTargetElement(look: TargetLook, label: string | null, withDot = true): HTMLElement {
  const root = document.createElement('div');
  root.className = `drv-target drv-target-${look}`;
  root.setAttribute('aria-hidden', 'true');
  if (look === 'pulse') {
    for (let i = 0; i < 2; i++) {
      const ring = document.createElement('span');
      ring.className = 'drv-pulse-ring';
      ring.style.animationDelay = `${i * 0.9}s`;
      root.append(ring);
    }
    if (withDot) {
      const dot = document.createElement('span');
      dot.className = 'drv-pulse-dot';
      root.append(dot);
    }
  }
  if (label) {
    const bubble = document.createElement('span');
    bubble.className = 'drv-target-label';
    bubble.textContent = label;
    root.append(bubble);
  }
  if (look === 'flag') {
    const stem = document.createElement('span');
    stem.className = 'drv-target-stem';
    root.append(stem);
  }
  return root;
}
