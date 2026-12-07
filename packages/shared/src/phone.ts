/**
 * Телефоны Казахстана: +7 7XX XXX XX XX. Принимаем 8-ку, 7-ку, пробелы, скобки, дефисы.
 */

/**
 * → «+77011234567» (Казахстан) или «+<код><номер>» для иностранных номеров (E.164),
 * null — если это не телефон. Иностранные номера принимаем: водители из соседних стран
 * не должны зависеть от казахстанской SIM (частая жалоба на пограничную э-очередь).
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, '');
  let d = digits;
  if (d.length === 11 && (d.startsWith('8') || d.startsWith('7'))) d = d.slice(1);
  if (d.length === 10 && d.startsWith('7')) return `+7${d}`;
  if (trimmed.startsWith('+') && digits.length >= 10 && digits.length <= 15 && !digits.startsWith('0')) {
    return `+${digits}`;
  }
  return null;
}

export function isKzPhone(phone: string): boolean {
  return /^\+77\d{9}$/.test(phone);
}

/** «+77011234567» → «+7 701 123 45 67» */
export function formatPhone(phone: string): string {
  const n = normalizePhone(phone);
  if (!n || !isKzPhone(n)) return n ?? phone;
  const d = n.slice(2);
  return `+7 ${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8, 10)}`;
}

/** «+7 701 ••• •• 67» — для экранов, где полный номер не нужен. */
export function maskPhone(phone: string): string {
  const n = normalizePhone(phone);
  if (!n) return phone;
  if (!isKzPhone(n)) return `${n.slice(0, 4)} ••• ${n.slice(-2)}`;
  const d = n.slice(2);
  return `+7 ${d.slice(0, 3)} ••• •• ${d.slice(8, 10)}`;
}
