/**
 * Запись в календарь телефона (.ics): окно на заводе с напоминанием «пора выезжать».
 * Файл открывается системным календарём (iPhone — «Добавить», Android — Google Календарь).
 */

export interface CalendarEvent {
  /** Постоянный id записи — повторное добавление обновит событие, а не создаст второе. */
  uid: string;
  start: number;
  end: number;
  title: string;
  location: string;
  description: string;
  /** Напоминание за столько минут до начала (выезд); null — без напоминания. */
  alarmMinutesBefore: number | null;
  /** Момент создания файла. */
  now: number;
}

/** 20261125T043000Z — время UTC в формате iCalendar. */
function icsTime(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Экранирование текста iCalendar: \, ; , и переводы строк. */
function icsText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

export function buildCalendarFile(event: CalendarEvent): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TuraJol//Driver//RU',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${event.uid}`,
    `DTSTAMP:${icsTime(event.now)}`,
    `DTSTART:${icsTime(event.start)}`,
    `DTEND:${icsTime(event.end)}`,
    `SUMMARY:${icsText(event.title)}`,
    `LOCATION:${icsText(event.location)}`,
    `DESCRIPTION:${icsText(event.description)}`,
  ];
  if (event.alarmMinutesBefore !== null && event.alarmMinutesBefore > 0) {
    lines.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsText(event.title)}`,
      `TRIGGER:-PT${Math.round(event.alarmMinutesBefore)}M`,
      'END:VALARM',
    );
  }
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

/** Отдать файл телефону: календарь откроет его сам. */
export function saveCalendarFile(fileName: string, content: string): void {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
